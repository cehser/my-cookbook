"""Import eines Gesamtexports (ZIP, Format ``my-cookbook-export`` Version 1, siehe ``export.py``).

- Das ZIP liegt als Datei vor (Upload als temporäre Datei, nie ganz im Speicher); Rezept-JSON
  und Bilder werden einzeln daraus gelesen, Bilder blockweise kopiert.
- Je Rezept eine eigene Transaktion: Ein fehlerhaftes Rezept landet in der Fehlerliste, der
  Rest wird importiert.
- ``data`` läuft durch ``RecipeData`` und ``normalize_recipe_data`` wie beim Speichern; alte
  Text-Zeiten werden so in Minuten umgerechnet (U.20).
- Bilder laufen über ``images.store_image_stream``: Format am Inhalt erkannt, WebP und
  Thumbnail neu erzeugt. Endungen und Pfade aus dem ZIP werden nicht übernommen; gelesen
  werden nur Einträge, deren Name exakt aus IDs besteht (kein Zip-Slip).
- Konflikt bei gleicher Rezept-ID: ``skip`` lässt das Rezept unverändert, ``overwrite``
  ersetzt Rezept, Tags und Bilder; die alten Bilddateien werden nach dem Commit gelöscht.
  Favoriten und Freigaben des Rezepts bleiben (die Zeile wird geändert, nicht neu angelegt).
- Bild-IDs aus dem Export bleiben, außer sie sind schon vergeben (fremdes Rezept oder ein
  ersetztes Bild desselben Rezepts): dann neu, damit keine Datei überschrieben wird.
"""

from __future__ import annotations

import json
import logging
import re
import uuid
import zipfile
from collections import Counter
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import IO, Any, Literal

from pydantic import BaseModel, Field, ValidationError, field_validator
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from app.config import settings
from app.models.image import ImageKind, RecipeImage
from app.models.recipe import Recipe
from app.models.user import AppUser
from app.recipe_nutrition import storable_data
from app.schemas.recipe import RecipeData
from app.services import images as image_service
from app.services.export import EXPORT_FORMAT, EXPORT_VERSION
from app.services.recipe_tags import sync_tags

log = logging.getLogger(__name__)

OnConflict = Literal["skip", "overwrite"]

# Manifest und Rezept-JSON sind klein; mehr ist kein Export dieser App
MAX_JSON_BYTES = 10 * 1024 * 1024
# Grenzen gegen ZIP-Bomben. Die Größe je Eintrag aus dem Verzeichnis ist verlässlich:
# ``ZipExtFile`` liefert nie mehr Bytes als ``file_size``. Je Bild großzügig über
# ``MAX_UPLOAD_SIZE_MB`` (Originale aus Altbestand oder Bild-Download), entpackt gesamt ein
# Vielfaches des Uploads (Bilder sind ``ZIP_STORED``, entpackt also kaum größer).
MAX_IMAGE_BYTES = max(50 * 1024 * 1024, image_service.MAX_BYTES)
UNPACKED_FACTOR = 4
MAX_ENTRIES = 100_000

_UUID = r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
_RECIPE_ENTRY = re.compile(rf"^recipes/({_UUID})\.json$")
_IMAGE_ENTRY = re.compile(rf"^images/({_UUID})\.[a-z0-9]{{1,10}}$")


class ImportFormatError(ValueError):
    """Datei ist kein lesbarer Export dieses Formats (Antwort 422)."""


class _RecipeError(Exception):
    """Rezept nicht importierbar; ``reason`` geht in die Fehlerliste."""

    def __init__(self, reason: str, recipe_id: str | None = None, name: str | None = None):
        super().__init__(reason)
        self.reason = reason
        self.recipe_id = recipe_id
        self.name = name


# --- Antwort -------------------------------------------------------------------------------


class ImportFailure(BaseModel):
    id: str | None
    recipe_name: str | None
    reason: str


class ImportSummary(BaseModel):
    created: int = 0
    skipped: int = 0
    overwritten: int = 0
    failed: int = 0
    images: int = Field(0, description="Importierte Bilder (Fotos und Vorlagen)")
    errors: list[ImportFailure] = Field(default_factory=list)


# --- Dokumente im ZIP ----------------------------------------------------------------------


class _ImageDoc(BaseModel):
    id: uuid.UUID
    kind: ImageKind = "photo"
    sort_order: int = Field(0, ge=0)
    filename: str | None = None
    file: str | None = None


class _RecipeDoc(BaseModel):
    id: uuid.UUID
    recipe_name: str = Field(min_length=1, max_length=500)
    data: RecipeData = Field(default_factory=RecipeData)
    tags: list[str] = Field(default_factory=list)
    created_at: datetime | None = None
    created_by: uuid.UUID | None = None
    updated_by: uuid.UUID | None = None
    images: list[_ImageDoc] = Field(default_factory=list)

    @field_validator("id")
    @classmethod
    def _reject_nil_uuid(cls, value: uuid.UUID) -> uuid.UUID:
        # Wie ``RecipeCreate``: Die Nil-UUID ist ein Platzhalter, keine Rezept-ID
        if value.int == 0:
            raise ValueError("Nil-UUID ist als Rezept-ID nicht erlaubt")
        return value


@dataclass
class _Context:
    admin_sub: uuid.UUID
    on_conflict: OnConflict
    known_subs: set[uuid.UUID]
    duplicates: frozenset[str] = frozenset()
    summary: ImportSummary = field(default_factory=ImportSummary)


def _read_json(zf: zipfile.ZipFile, name: str) -> Any:
    info = zf.getinfo(name)
    if info.file_size > MAX_JSON_BYTES:
        raise ValueError(f"{name} ist zu groß")
    with zf.open(info) as f:
        return json.loads(f.read().decode("utf-8"))


def open_export(fileobj: IO[bytes]) -> zipfile.ZipFile:
    """ZIP öffnen und das Manifest prüfen; ``ImportFormatError`` mit Klartext sonst."""
    try:
        zf = zipfile.ZipFile(fileobj)
    except (zipfile.BadZipFile, OSError, ValueError) as e:
        raise ImportFormatError("Keine gültige ZIP-Datei") from e
    try:
        manifest = _read_json(zf, "manifest.json")
    except KeyError as e:
        zf.close()
        raise ImportFormatError("Kein my-cookbook-Export: manifest.json fehlt") from e
    except (ValueError, zipfile.BadZipFile, OSError) as e:
        zf.close()
        raise ImportFormatError("manifest.json ist nicht lesbar") from e
    if not isinstance(manifest, dict) or manifest.get("format") != EXPORT_FORMAT:
        zf.close()
        raise ImportFormatError(f"Kein my-cookbook-Export (format ≠ {EXPORT_FORMAT!r})")
    if manifest.get("version") != EXPORT_VERSION:
        zf.close()
        raise ImportFormatError(
            f"Exportversion {manifest.get('version')!r} wird nicht unterstützt "
            f"(erwartet {EXPORT_VERSION})"
        )
    try:
        _check_limits(zf)
    except ImportFormatError:
        zf.close()
        raise
    return zf


def max_unpacked_bytes() -> int:
    return UNPACKED_FACTOR * settings.max_import_size_mb * 1024 * 1024


def _check_limits(zf: zipfile.ZipFile) -> None:
    """Anzahl der Einträge und entpackte Gesamtgröße begrenzen (ZIP-Bomben)."""
    infos = zf.infolist()
    if len(infos) > MAX_ENTRIES:
        raise ImportFormatError(f"Zu viele Einträge im ZIP ({len(infos)}, höchstens {MAX_ENTRIES})")
    unpacked = sum(i.file_size for i in infos)
    if unpacked > max_unpacked_bytes():
        mb = max_unpacked_bytes() // (1024 * 1024)
        raise ImportFormatError(
            f"ZIP entpackt zu groß ({unpacked // (1024 * 1024)} MB, höchstens {mb} MB)"
        )


def duplicate_names(zf: zipfile.ZipFile) -> frozenset[str]:
    """Namen, die mehrfach im ZIP stehen: Welcher Eintrag gemeint ist, bleibt offen."""
    return frozenset(name for name, n in Counter(zf.namelist()).items() if n > 1)


def _validation_reason(err: ValidationError) -> str:
    first = err.errors()[0]
    loc = ".".join(str(p) for p in first.get("loc", ()))
    return f"Ungültige Daten ({loc}: {first.get('msg')})" if loc else "Ungültige Daten"


def _read_recipe(zf: zipfile.ZipFile, name: str, duplicates: frozenset[str]) -> _RecipeDoc:
    """Rezept-JSON lesen und prüfen (Threadpool); Fehler als ``_RecipeError``."""
    match = _RECIPE_ENTRY.match(name)
    entry_id = match.group(1) if match else None
    try:
        raw = _read_json(zf, name)
    except (ValueError, zipfile.BadZipFile, OSError) as e:
        raise _RecipeError(f"Rezeptdatei nicht lesbar ({e})", entry_id) from e
    raw_name = raw.get("recipe_name") if isinstance(raw, dict) else None
    shown = raw_name if isinstance(raw_name, str) else None
    try:
        doc = _RecipeDoc.model_validate(raw)
    except ValidationError as e:
        raise _RecipeError(_validation_reason(e), entry_id, shown) from e
    if str(doc.id) != entry_id:
        raise _RecipeError("ID passt nicht zum Dateinamen im ZIP", entry_id, shown)
    for img in doc.images:
        if img.file is None:
            continue
        m = _IMAGE_ENTRY.match(img.file)
        if not m or m.group(1) != str(img.id):
            raise _RecipeError(f"Ungültiger Bildpfad im ZIP: {img.file[:100]}", entry_id, shown)
        info = zf.NameToInfo.get(img.file)
        if info is None:
            raise _RecipeError(f"Bilddatei fehlt im ZIP: {img.file}", entry_id, shown)
        if img.file in duplicates:
            raise _RecipeError(f"Bilddatei doppelt im ZIP: {img.file}", entry_id, shown)
        if info.file_size > MAX_IMAGE_BYTES:
            raise _RecipeError(
                f"Bild {img.id} zu groß ({info.file_size // (1024 * 1024)} MB, "
                f"höchstens {MAX_IMAGE_BYTES // (1024 * 1024)} MB)",
                entry_id,
                shown,
            )
    return doc


def _store_from_zip(
    zf: zipfile.ZipFile, arcname: str, recipe_id: uuid.UUID, image_id: uuid.UUID
) -> image_service.StoredImage:
    with zf.open(arcname) as src:
        return image_service.store_image_stream(recipe_id, image_id, src)


def _user_or_admin(sub: uuid.UUID | None, ctx: _Context) -> uuid.UUID:
    return sub if sub is not None and sub in ctx.known_subs else ctx.admin_sub


def _created_at(doc: _RecipeDoc) -> Any:
    if doc.created_at is None:
        return func.now()
    value = doc.created_at
    return value if value.tzinfo else value.replace(tzinfo=UTC)


async def _taken_image_ids(ids: list[uuid.UUID], db: AsyncSession) -> set[uuid.UUID]:
    if not ids:
        return set()
    rows = await db.execute(select(RecipeImage.id).where(RecipeImage.id.in_(ids)))
    return set(rows.scalars())


async def _apply_recipe(
    zf: zipfile.ZipFile,
    doc: _RecipeDoc,
    existing: Recipe | None,
    ctx: _Context,
    db: AsyncSession,
    written: list[image_service.StoredImage],
) -> list[RecipeImage]:
    """Rezept, Tags und Bilder schreiben (ohne Commit); gibt die ersetzten Bilder zurück."""
    data = storable_data(doc.data)
    old_images: list[RecipeImage] = []
    if existing is not None:
        rows = await db.execute(select(RecipeImage).where(RecipeImage.recipe_id == doc.id))
        # Abzug für das Löschen der Dateien nach dem Commit (Session-Objekte verfallen)
        old_images = [
            RecipeImage(
                id=i.id,
                recipe_id=i.recipe_id,
                file_path=i.file_path,
                thumbnail_path=i.thumbnail_path,
            )
            for i in rows.scalars()
        ]
        await db.execute(delete(RecipeImage).where(RecipeImage.recipe_id == doc.id))
        recipe = existing
    else:
        recipe = Recipe(id=doc.id)
        db.add(recipe)
    recipe.recipe_name = doc.recipe_name
    recipe.data = data
    recipe.created_by = _user_or_admin(doc.created_by, ctx)
    recipe.updated_by = _user_or_admin(doc.updated_by, ctx)
    recipe.created_at = _created_at(doc)
    recipe.updated_at = func.now()
    await db.flush()
    await sync_tags(doc.id, doc.tags, db)

    files = [img for img in doc.images if img.file is not None]
    taken = await _taken_image_ids([img.id for img in files], db)
    taken |= {old.id for old in old_images}
    for img in files:
        image_id = img.id if img.id not in taken else uuid.uuid4()
        taken.add(image_id)
        try:
            stored = await run_in_threadpool(_store_from_zip, zf, img.file, doc.id, image_id)
        except Exception as e:
            log.warning("Import: Bild %s von Rezept %s nicht verarbeitet: %s", img.id, doc.id, e)
            raise _RecipeError(f"Bild {img.id}: Bildverarbeitung fehlgeschlagen ({e})") from e
        written.append(stored)
        db.add(
            RecipeImage(
                id=image_id,
                recipe_id=doc.id,
                filename=img.filename or stored.base_name,
                mime_type="image/webp",
                file_path=stored.file_path,
                thumbnail_path=stored.thumbnail_path,
                file_size=zf.getinfo(img.file).file_size,
                sort_order=img.sort_order,
                kind=img.kind,
                uploaded_by=ctx.admin_sub,
            )
        )
    await db.flush()
    return old_images


def _remove_written(written: list[image_service.StoredImage], recipe_id: uuid.UUID) -> None:
    for stored in written:
        image_service.delete_image_files(
            RecipeImage(
                id=stored.image_id,
                recipe_id=recipe_id,
                file_path=stored.file_path,
                thumbnail_path=stored.thumbnail_path,
            )
        )


async def _import_recipe(zf: zipfile.ZipFile, name: str, ctx: _Context, db: AsyncSession) -> None:
    doc = await run_in_threadpool(_read_recipe, zf, name, ctx.duplicates)
    existing = await db.get(Recipe, doc.id)
    if existing is not None and ctx.on_conflict == "skip":
        await db.rollback()
        ctx.summary.skipped += 1
        return

    written: list[image_service.StoredImage] = []
    try:
        old_images = await _apply_recipe(zf, doc, existing, ctx, db, written)
        await db.commit()
    except BaseException as e:
        await db.rollback()
        await run_in_threadpool(_remove_written, written, doc.id)
        if isinstance(e, _RecipeError):
            e.recipe_id, e.name = str(doc.id), doc.recipe_name
            raise
        if isinstance(e, Exception):
            log.exception("Import: Rezept %s fehlgeschlagen", doc.id)
            reason = f"Interner Fehler ({type(e).__name__})"
            raise _RecipeError(reason, str(doc.id), doc.recipe_name) from e
        raise

    for old in old_images:
        image_service.delete_image_files(old)
    ctx.summary.images += len(written)
    if existing is None:
        ctx.summary.created += 1
    else:
        ctx.summary.overwritten += 1


def _fail(ctx: _Context, recipe_id: str | None, name: str | None, reason: str) -> None:
    ctx.summary.failed += 1
    ctx.summary.errors.append(ImportFailure(id=recipe_id, recipe_name=name, reason=reason))


async def import_export(
    fileobj: IO[bytes], on_conflict: OnConflict, admin_sub: uuid.UUID, db: AsyncSession
) -> ImportSummary:
    """ZIP einspielen; ``ImportFormatError`` vor dem ersten Rezept, sonst Zusammenfassung."""
    zf = await run_in_threadpool(open_export, fileobj)
    try:
        known = set((await db.execute(select(AppUser.oidc_sub))).scalars())
        # Die Abfrage öffnet eine Transaktion; jedes Rezept beginnt seine eigene
        await db.commit()
        ctx = _Context(
            admin_sub=admin_sub,
            on_conflict=on_conflict,
            known_subs=known,
            duplicates=duplicate_names(zf),
        )

        # set: Doppelte Einträge nur einmal ansehen (und als Fehler melden)
        for name in sorted(set(zf.namelist())):
            if not name.startswith("recipes/") or name.endswith("/"):
                continue
            match = _RECIPE_ENTRY.match(name)
            if not match:
                _fail(ctx, None, None, f"Ungültiger Pfad im ZIP: {name[:100]}")
                continue
            if name in ctx.duplicates:
                _fail(ctx, match.group(1), None, "Rezept doppelt im ZIP, nicht importiert")
                continue
            try:
                await _import_recipe(zf, name, ctx, db)
            except _RecipeError as e:
                _fail(ctx, e.recipe_id, e.name, e.reason)
            except Exception as e:
                log.exception("Import: Rezept %s fehlgeschlagen", name)
                await db.rollback()
                entry_id = _RECIPE_ENTRY.match(name).group(1)
                _fail(ctx, entry_id, None, f"Interner Fehler ({type(e).__name__})")
        s = ctx.summary
        log.info(
            "Import (%s): %d angelegt, %d übersprungen, %d überschrieben, %d Fehler, %d Bilder",
            on_conflict,
            s.created,
            s.skipped,
            s.overwritten,
            s.failed,
            s.images,
        )
        return s
    finally:
        zf.close()
