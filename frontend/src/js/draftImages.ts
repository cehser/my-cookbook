/**
 * Fotos im Entwurf (7.1, Entscheidung „Fotos A“) und vorgemerkte Uploads.
 *
 * Ein im Editor gewähltes Titelfoto, das Entfernen des Fotos und die Seiten
 * eines KI-Imports (Vorlage) liegen bis zum Speichern in der IndexedDB, je
 * Nutzer (`sub`) und Rezept: `draftImages:<sub>:<uuid>`. Nach dem Speichern
 * wandern sie in die Upload-Vormerkung `imageUploads:<sub>:<uuid>`; die
 * Übertragung (`store/imageUploads.ts`) lädt sie hoch, sobald das Rezept auf
 * dem Server ist.
 *
 * Blobs werden als `ArrayBuffer` mit Typ gespeichert, nicht als `Blob`
 * (ältere WebKit-Versionen konnten Blobs in IndexedDB nicht ablegen; ob das
 * heute noch gilt, ist unbestätigt). Je Eintrag höchstens
 * `MAX_DRAFT_IMAGE_BYTES`; darüber `DraftImagesTooLargeError`, nichts wird
 * geschrieben. Lesefehler (privater Modus, keine IndexedDB) ergeben `null`,
 * Schreibfehler werden geworfen: Der Aufrufer meldet ehrlich, dass das Foto
 * nicht im Entwurf liegt.
 */

import { del, get, keys, set } from "idb-keyval";
import { sameUser } from "@/auth/userId";
import { generateUUID } from "@/js/uuid";

/** Obergrenze je Entwurf (Foto plus Vorlagenseiten). */
export const MAX_DRAFT_IMAGE_BYTES = 25 * 1024 * 1024;

/** Bildänderungen eines Entwurfs bzw. eines gespeicherten Rezepts. */
export interface DraftImages {
  /** Neues Titelfoto; `null`: vorhandenes Foto entfernen; fehlt: unverändert */
  photo?: Blob | null;
  /** Seiten des KI-Imports (Vorlage, `kind=source`) in Seitenreihenfolge */
  sources?: Blob[];
}

interface StoredBlob {
  type: string;
  name?: string;
  data: ArrayBuffer;
}

interface StoredEntry {
  sub: string;
  uuid: string;
  /** Zeitpunkt des Schreibens (ms, nur Entwurfsfotos, seit W.53) */
  savedAt?: number;
  /**
   * Kennung des vorgemerkten Fotos (nur Upload-Vormerkung, seit 12.8): Die
   * Anzeige erkennt daran ein unverändertes Foto und behält ihre Object-URL.
   */
  photoId?: string;
  photo?: StoredBlob | null;
  sources?: StoredBlob[];
}

export class DraftImagesTooLargeError extends Error {
  constructor(public readonly bytes: number) {
    super("Fotos zu groß für den Entwurf");
    this.name = "DraftImagesTooLargeError";
  }
}

const DRAFT_PREFIX = "draftImages:";
const UPLOAD_PREFIX = "imageUploads:";
const draftKey = (sub: string, uuid: string) => `${DRAFT_PREFIX}${sub}:${uuid}`;
const uploadKey = (sub: string, uuid: string) =>
  `${UPLOAD_PREFIX}${sub}:${uuid}`;

/** Keine Änderung: kein Foto gewählt, nichts entfernt, keine Vorlage. */
export function isEmptyImages(images: DraftImages | null | undefined): boolean {
  return (
    !images || (images.photo === undefined && !(images.sources?.length ?? 0))
  );
}

/** Gesamtgröße in Bytes. */
export function imagesSize(images: DraftImages): number {
  return (
    (images.photo?.size ?? 0) +
    (images.sources ?? []).reduce((sum, b) => sum + b.size, 0)
  );
}

async function toStored(blob: Blob): Promise<StoredBlob> {
  const stored: StoredBlob = {
    type: blob.type,
    data: await blob.arrayBuffer(),
  };
  if (blob instanceof File) stored.name = blob.name;
  return stored;
}

function fromStored(stored: StoredBlob): Blob {
  return stored.name
    ? new File([stored.data], stored.name, { type: stored.type })
    : new Blob([stored.data], { type: stored.type });
}

async function toEntry(
  sub: string,
  uuid: string,
  images: DraftImages,
): Promise<StoredEntry> {
  const entry: StoredEntry = { sub, uuid };
  if (images.photo !== undefined) {
    entry.photo = images.photo ? await toStored(images.photo) : null;
  }
  if (images.sources?.length) {
    entry.sources = await Promise.all(images.sources.map(toStored));
  }
  return entry;
}

function fromEntry(entry: StoredEntry): DraftImages {
  const images: DraftImages = {};
  if (entry.photo !== undefined) {
    images.photo = entry.photo ? fromStored(entry.photo) : null;
  }
  if (entry.sources?.length) images.sources = entry.sources.map(fromStored);
  return images;
}

/** Eintrag lesen, nur für denselben Nutzer; Lesefehler → `null`. */
async function readEntry(
  key: string,
  sub: string,
): Promise<StoredEntry | null> {
  try {
    const entry = (await get(key)) as StoredEntry | undefined;
    if (!entry || !sameUser(entry.sub, sub)) return null;
    return entry;
  } catch (e) {
    console.warn(`[DraftImages] Lesen von "${key}" fehlgeschlagen`, e);
    return null;
  }
}

async function remove(key: string): Promise<void> {
  try {
    await del(key);
  } catch (e) {
    console.warn(`[DraftImages] Löschen von "${key}" fehlgeschlagen`, e);
  }
}

// --- Entwurf ---

/** Fotos im Entwurf; `null` ohne Eintrag, für einen anderen Nutzer oder bei Lesefehler. */
export async function readDraftImages(
  sub: string,
  uuid: string,
): Promise<DraftImages | null> {
  const entry = await readEntry(draftKey(sub, uuid), sub);
  return entry ? fromEntry(entry) : null;
}

/**
 * Fotos im Entwurf ablegen; ohne Änderung wird der Eintrag entfernt. Wirft
 * `DraftImagesTooLargeError` über der Obergrenze (nichts geschrieben) und
 * Fehler der IndexedDB.
 */
export async function writeDraftImages(
  sub: string,
  uuid: string,
  images: DraftImages,
): Promise<void> {
  if (isEmptyImages(images)) {
    await deleteDraftImages(sub, uuid);
    return;
  }
  const bytes = imagesSize(images);
  if (bytes > MAX_DRAFT_IMAGE_BYTES) throw new DraftImagesTooLargeError(bytes);
  const entry = await toEntry(sub, uuid, images);
  entry.savedAt = Date.now();
  await set(draftKey(sub, uuid), entry);
}

/** Fotos des Entwurfs löschen (Verwerfen, nach dem Speichern). */
export function deleteDraftImages(sub: string, uuid: string): Promise<void> {
  return remove(draftKey(sub, uuid));
}

// --- Upload-Vormerkung ---

/**
 * Bildänderungen eines gespeicherten Rezepts zum Hochladen vormerken. Eine
 * schon vorgemerkte Änderung wird ergänzt: ein neueres Foto bzw. Entfernen
 * ersetzt das ältere, Vorlagenseiten kommen hinzu. Wirft bei Fehlern der
 * IndexedDB (dann ist nichts vorgemerkt). Liefert die Kennung des
 * vorgemerkten Fotos (`QueuedPhoto.id`), ohne Foto-Änderung `undefined`.
 */
export async function queueImageUploads(
  sub: string,
  uuid: string,
  images: DraftImages,
): Promise<string | undefined> {
  if (isEmptyImages(images)) return undefined;
  const key = uploadKey(sub, uuid);
  const before = (await get(key)) as StoredEntry | undefined;
  const added = await toEntry(sub, uuid, images);
  const entry: StoredEntry =
    before && sameUser(before.sub, sub) ? { ...before } : { sub, uuid };
  if (added.photo !== undefined) {
    entry.photo = added.photo;
    entry.photoId = generateUUID();
  }
  if (added.sources)
    entry.sources = [...(entry.sources ?? []), ...added.sources];
  await set(key, entry);
  return added.photo !== undefined ? entry.photoId : undefined;
}

/** Vorgemerktes Titelfoto eines Rezepts (Anzeige, 12.8). */
export interface QueuedPhoto {
  uuid: string;
  /** Neues Foto; `null`: Foto wird entfernt */
  photo: Blob | null;
  /** Gleich, solange das vorgemerkte Foto dasselbe ist */
  id: string;
}

/**
 * Vorgemerkte Titelfotos eines Nutzers. `get` liest jeden Eintrag ganz
 * (auch die Vorlagenseiten); zu Blobs wird nur das Titelfoto. Einträge ohne
 * Foto-Änderung fehlen. Lesefehler → leere Liste
 * (die Anzeige zeigt dann den Server).
 */
export async function listQueuedPhotos(sub: string): Promise<QueuedPhoto[]> {
  let all: IDBValidKey[];
  try {
    all = await keys();
  } catch (e) {
    console.warn("[DraftImages] Upload-Vormerkung nicht lesbar", e);
    return [];
  }
  const result: QueuedPhoto[] = [];
  for (const key of all) {
    if (typeof key !== "string" || !key.startsWith(UPLOAD_PREFIX)) continue;
    const entry = await readEntry(key, sub);
    if (!entry || entry.photo === undefined) continue;
    const stored = entry.photo;
    result.push({
      uuid: entry.uuid,
      photo: stored ? fromStored(stored) : null,
      // Vormerkungen vor 12.8 tragen keine Kennung: aus Typ und Größe
      id:
        entry.photoId ??
        (stored ? `${stored.type}:${stored.data.byteLength}` : "removed"),
    });
  }
  return result;
}

/** Vorgemerkte Uploads eines Nutzers; Lesefehler → leere Liste. */
export async function listQueuedUploads(
  sub: string,
): Promise<{ uuid: string; images: DraftImages }[]> {
  let all: IDBValidKey[];
  try {
    all = await keys();
  } catch (e) {
    console.warn("[DraftImages] Upload-Vormerkung nicht lesbar", e);
    return [];
  }
  const result: { uuid: string; images: DraftImages }[] = [];
  for (const key of all) {
    if (typeof key !== "string" || !key.startsWith(UPLOAD_PREFIX)) continue;
    const entry = await readEntry(key, sub);
    if (entry) result.push({ uuid: entry.uuid, images: fromEntry(entry) });
  }
  return result;
}

/**
 * Zahl der Rezepte mit vorgemerktem Upload des Nutzers (Abmelde-Rückfrage,
 * 12.9). Anders als `listQueuedUploads` wirft sie bei Lesefehlern: „nicht
 * lesbar“ ist nicht „nichts vorgemerkt“.
 *
 * Nur über die Schlüssel (`imageUploads:<sub>:<uuid>`), ohne die Einträge
 * samt Fotos zu lesen (Nacharbeit 1): Ein Schlüssel steht nur für eine
 * nicht leere Vormerkung (`queueImageUploads` schreibt keine leere,
 * `updateQueuedUpload` entfernt den Schlüssel ohne Rest), und der `sub` im
 * Schlüssel ist der des Eintrags. Der `sub` reicht bis zum letzten `:`.
 */
export async function countQueuedUploads(sub: string): Promise<number> {
  let count = 0;
  for (const key of await keys()) {
    if (typeof key !== "string" || !key.startsWith(UPLOAD_PREFIX)) continue;
    const rest = key.slice(UPLOAD_PREFIX.length);
    if (sameUser(rest.slice(0, rest.lastIndexOf(":")), sub)) count++;
  }
  return count;
}

/**
 * Rest eines vorgemerkten Uploads speichern (nach Teilerfolg), ohne Rest den
 * Eintrag entfernen. Fehler werden nur protokolliert: Schlimmstenfalls wird
 * ein Teil erneut hochgeladen.
 */
export async function updateQueuedUpload(
  sub: string,
  uuid: string,
  rest: DraftImages,
): Promise<void> {
  const key = uploadKey(sub, uuid);
  if (isEmptyImages(rest)) {
    await remove(key);
    return;
  }
  try {
    await set(key, await toEntry(sub, uuid, rest));
  } catch (e) {
    console.warn(`[DraftImages] Schreiben von "${key}" fehlgeschlagen`, e);
  }
}

/**
 * Rezept gelöscht: Fotos im Entwurf und vorgemerkte Uploads des Nutzers
 * entfernen (sonst blieben sie verwaist in der IndexedDB).
 */
export async function forgetRecipeImages(
  sub: string,
  uuid: string,
): Promise<void> {
  await Promise.all([
    remove(draftKey(sub, uuid)),
    remove(uploadKey(sub, uuid)),
  ]);
}

/**
 * Fotos eines Rezepts auf eine andere ID umschlüsseln (12.6, „Meine als
 * Kopie behalten“): Upload-Vormerkung und Entwurfsfotos des Nutzers gehen an
 * `to`; eine schon vorhandene Upload-Vormerkung von `to` wird ergänzt. Wirft
 * bei Lese- und Schreibfehlern (dann bleibt die Quelle stehen; ein
 * Lesefehler darf nicht als „keine Fotos“ gelten, sonst gingen sie ans
 * Original, Nacharbeit 1).
 */
export async function moveRecipeImages(
  sub: string,
  from: string,
  to: string,
): Promise<void> {
  const strictRead = async (key: string) => {
    const entry = (await get(key)) as StoredEntry | undefined;
    return entry && sameUser(entry.sub, sub) ? entry : null;
  };
  const upload = await strictRead(uploadKey(sub, from));
  if (upload) {
    await queueImageUploads(sub, to, fromEntry(upload));
    await del(uploadKey(sub, from));
  }
  const draft = await strictRead(draftKey(sub, from));
  if (draft) {
    await set(draftKey(sub, to), { ...draft, uuid: to, savedAt: Date.now() });
    await remove(draftKey(sub, from));
  }
}

// --- Aufräumen (W.53) ---

/**
 * Eintrag ohne Bilddaten: tatsächlicher Schlüssel (der `sub` darin kann
 * anders geschrieben sein als der gesuchte, gefunden wird per `sameUser`),
 * Rezept-ID und, bei Entwurfsfotos, Schreibzeitpunkt.
 */
export interface StoredImagesInfo {
  key: string;
  uuid: string;
  savedAt?: number;
}

/**
 * Entwurfsfotos bzw. Upload-Vormerkungen eines Nutzers, ohne die Bilder zu
 * dekodieren. Wirft bei Fehlern der IndexedDB (der Aufrufer räumt dann
 * nichts auf).
 */
export async function listStoredImages(
  kind: "draft" | "upload",
  sub: string,
): Promise<StoredImagesInfo[]> {
  const prefix = kind === "draft" ? DRAFT_PREFIX : UPLOAD_PREFIX;
  const result: StoredImagesInfo[] = [];
  for (const key of await keys()) {
    if (typeof key !== "string" || !key.startsWith(prefix)) continue;
    const entry = (await get(key)) as StoredEntry | undefined;
    if (!entry || !sameUser(entry.sub, sub)) continue;
    result.push({ key, uuid: entry.uuid, savedAt: entry.savedAt });
  }
  return result;
}

/**
 * Rezept-IDs aller Entwurfsfotos und Upload-Vormerkungen, gleich welches
 * Nutzers (nur aus den Schlüsseln, ohne die Einträge zu lesen). Wirft bei
 * Fehlern der IndexedDB.
 */
export async function storedImageRecipeIds(): Promise<Set<string>> {
  const ids = new Set<string>();
  for (const key of await keys()) {
    if (typeof key !== "string") continue;
    if (!key.startsWith(DRAFT_PREFIX) && !key.startsWith(UPLOAD_PREFIX)) {
      continue;
    }
    ids.add(key.slice(key.lastIndexOf(":") + 1));
  }
  return ids;
}

/** Von `listStoredImages` gefundenen Eintrag löschen (Fehler nur protokolliert). */
export function deleteStoredImages(info: StoredImagesInfo): Promise<void> {
  return remove(info.key);
}
