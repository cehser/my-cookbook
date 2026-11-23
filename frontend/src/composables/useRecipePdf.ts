import { ref, shallowRef } from "vue";
import type { Recipe } from "@/types/recipe";
import { recipePdfDefinition, type PdfScaling } from "@/js/recipePdf";
import { shrinkImage } from "@/js/imageResize";
import { saveBlob } from "@/js/download";
import { slugify } from "@/js/slug";

/** Bild im PDF: lange Kante in Pixeln und JPEG-Qualität (Dateigröße) */
export const PDF_IMAGE_EDGE_PX = 1200;
export const PDF_IMAGE_QUALITY = 0.8;

export type PdfState = "idle" | "busy" | "ready" | "error";

export const PDF_ERROR_TEXT = "PDF konnte nicht erstellt werden.";
export const PDF_SHARE_ERROR_TEXT =
  "Teilen hat nicht geklappt. Bitte „Herunterladen“ verwenden.";

/** Dateiname aus dem Rezeptnamen (`js/slug.ts`) */
export function pdfFileName(recipeName: string): string {
  return `${slugify(recipeName) || "rezept"}.pdf`;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** Höchstdauer für das Bild (Laden samt Body), danach PDF ohne Bild */
export const PDF_IMAGE_TIMEOUT_MS = 10_000;

export const PDF_NO_IMAGE_TEXT = "Bild nicht geladen, PDF ohne Bild.";

/**
 * Bild über die vorhandene URL laden (Service Worker: CacheFirst) und
 * verkleinern. Scheitert das (offline ohne Cache, fremde Origin ohne CORS,
 * hängendes Netz nach `PDF_IMAGE_TIMEOUT_MS`), entsteht das PDF ohne Bild:
 * `null`. Ohne Bild-URL `undefined`.
 */
async function loadImage(src: string): Promise<string | null | undefined> {
  if (!src) return undefined;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PDF_IMAGE_TIMEOUT_MS);
  try {
    const response = await fetch(src, { signal: controller.signal });
    if (!response.ok) return null;
    const blob = await response.blob();
    clearTimeout(timer);
    const small = await shrinkImage(blob, PDF_IMAGE_EDGE_PX, PDF_IMAGE_QUALITY);
    return await blobToDataUrl(small);
  } catch (error) {
    console.warn("PDF: Bild nicht geladen", error);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Kann das Gerät die Datei per System-Teilen weitergeben? */
export function canShareFile(file: File): boolean {
  try {
    return (
      typeof navigator.share === "function" &&
      typeof navigator.canShare === "function" &&
      navigator.canShare({ files: [file] })
    );
  } catch {
    return false;
  }
}

/**
 * PDF eines Rezepts erzeugen und weitergeben (10.1). Erst erzeugen, dann
 * teilen: `navigator.share` braucht eine frische Nutzergeste (iOS, U.14),
 * die nach der Erzeugung verbraucht ist. `share()` deshalb nur aus einem
 * eigenen Tipp aufrufen.
 */
export function useRecipePdf() {
  const state = ref<PdfState>("idle");
  const file = shallowRef<File | null>(null);
  const error = ref("");
  /** Hinweis zum fertigen PDF, z. B. ohne Bild */
  const notice = ref("");
  const shareable = ref(false);
  let seq = 0;

  function reset() {
    seq++;
    state.value = "idle";
    file.value = null;
    error.value = "";
    notice.value = "";
    shareable.value = false;
  }

  async function create(
    recipe: Recipe,
    scaling: PdfScaling,
    imageSrc: string,
  ): Promise<File | null> {
    const mine = ++seq;
    state.value = "busy";
    file.value = null;
    error.value = "";
    notice.value = "";
    try {
      const image = await loadImage(imageSrc);
      if (mine !== seq) return null;
      if (image === null) notice.value = PDF_NO_IMAGE_TEXT;
      const definition = recipePdfDefinition(recipe, {
        ...scaling,
        image: image ?? null,
      });
      const { renderPdf } = await import("@/js/pdfRenderer");
      const blob = await renderPdf(definition);
      if (mine !== seq) return null;
      const result = new File([blob], pdfFileName(recipe.recipe_name), {
        type: "application/pdf",
      });
      file.value = result;
      shareable.value = canShareFile(result);
      state.value = "ready";
      return result;
    } catch (err) {
      if (mine !== seq) return null;
      console.error("PDF-Erzeugung fehlgeschlagen:", err);
      error.value = PDF_ERROR_TEXT;
      state.value = "error";
      return null;
    }
  }

  function download() {
    if (file.value) saveBlob(file.value, file.value.name);
  }

  /** Teilen per System-Dialog; nur aus einem eigenen Tipp aufrufen */
  async function share(title: string): Promise<boolean> {
    if (!file.value) return false;
    error.value = "";
    try {
      await navigator.share({ files: [file.value], title });
      return true;
    } catch (err) {
      // Abbruch im Teilen-Dialog: keine Meldung
      if (err instanceof DOMException && err.name === "AbortError") {
        return false;
      }
      console.error("PDF teilen fehlgeschlagen:", err);
      error.value = PDF_SHARE_ERROR_TEXT;
      return false;
    }
  }

  return {
    state,
    file,
    error,
    notice,
    shareable,
    create,
    download,
    share,
    reset,
  };
}
