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

/**
 * Bild über die vorhandene URL laden (Service Worker: CacheFirst) und
 * verkleinern. Scheitert das (offline ohne Cache, fremde Origin ohne CORS),
 * entsteht das PDF ohne Bild.
 */
async function loadImage(src: string): Promise<string | null> {
  if (!src) return null;
  try {
    const response = await fetch(src);
    if (!response.ok) return null;
    const small = await shrinkImage(
      await response.blob(),
      PDF_IMAGE_EDGE_PX,
      PDF_IMAGE_QUALITY,
    );
    return await blobToDataUrl(small);
  } catch (error) {
    console.warn("PDF: Bild nicht geladen", error);
    return null;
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
  const shareable = ref(false);
  let seq = 0;

  function reset() {
    seq++;
    state.value = "idle";
    file.value = null;
    error.value = "";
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
    try {
      const image = await loadImage(imageSrc);
      const definition = recipePdfDefinition(recipe, { ...scaling, image });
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

  return { state, file, error, shareable, create, download, share, reset };
}
