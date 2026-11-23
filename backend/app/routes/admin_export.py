"""Gesamtexport und -import als ZIP (nur ``admin``).

Aufbau in ``app/services/export.py``, Import in ``app/services/import_zip.py``.
"""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import FileResponse
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.background import BackgroundTask
from starlette.datastructures import UploadFile

from app.auth.dependencies import require_admin
from app.config import settings
from app.database import get_db
from app.models.user import AppUser
from app.services import export as export_service
from app.services import import_zip as import_service

router = APIRouter(prefix="/v1/admin", tags=["admin"])


@router.get(
    "/export",
    response_class=FileResponse,
    responses={200: {"content": {"application/zip": {}}, "description": "ZIP-Export"}},
)
async def export_all(
    _: AppUser = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> FileResponse:
    """Alle Rezepte mit Tags und Bildern (Originale, Vorlagen) als ZIP, Format Version 1."""
    export = await export_service.create_export(db)
    return FileResponse(
        export.path,
        media_type="application/zip",
        filename=export.filename,
        headers={"Cache-Control": "no-store"},
        # Temporäre Datei nach dem Ausliefern entfernen
        background=BackgroundTask(export.path.unlink, missing_ok=True),
    )


def _check_length(request: Request) -> None:
    """Größe vor dem Lesen des Bodys prüfen; ohne ``Content-Length`` keine Grenze möglich."""
    raw = request.headers.get("content-length")
    if raw is None:
        raise HTTPException(
            status_code=status.HTTP_411_LENGTH_REQUIRED, detail="Content-Length fehlt"
        )
    try:
        length = int(raw)
    except ValueError as e:
        raise HTTPException(status_code=400, detail="Ungültige Content-Length") from e
    if length > settings.max_import_size_mb * 1024 * 1024:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail=f"Datei zu groß. Maximum: {settings.max_import_size_mb} MB",
        )


@router.post(
    "/import",
    response_model=import_service.ImportSummary,
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {
                "multipart/form-data": {
                    "schema": {
                        "type": "object",
                        "required": ["file"],
                        "properties": {"file": {"type": "string", "format": "binary"}},
                    }
                }
            },
        }
    },
    responses={
        411: {"description": "`Content-Length` fehlt"},
        413: {"description": "Größer als `MAX_IMPORT_SIZE_MB`"},
        422: {"description": "Keine Datei, kein ZIP oder falsches Format/Version (`detail`)"},
    },
)
async def import_all(
    request: Request,
    on_conflict: Literal["skip", "overwrite"] = Query(
        "skip", description="Rezept mit gleicher ID überspringen oder ersetzen"
    ),
    admin: AppUser = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> import_service.ImportSummary:
    """Gesamtexport (ZIP, Version 1) einspielen; Zusammenfassung mit Fehlern je Rezept.

    Der Body wird nicht über einen Parameter gelesen, sondern erst nach Rolle und Größe:
    Starlette legt die Datei als ``SpooledTemporaryFile`` ab (ab 1 MiB auf der Platte,
    unter Linux ohne Namen im Dateisystem, verschwindet also auch bei einem Absturz).
    """
    _check_length(request)
    async with request.form(max_files=1, max_fields=1) as form:
        upload = form.get("file")
        if not isinstance(upload, UploadFile):
            raise HTTPException(status_code=422, detail="Keine Datei im Feld „file“")
        try:
            return await import_service.import_export(upload.file, on_conflict, admin.oidc_sub, db)
        except import_service.ImportFormatError as e:
            raise HTTPException(status_code=422, detail=str(e)) from e
