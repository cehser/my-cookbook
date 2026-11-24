/**
 * Zustand des KI-Imports: Seiten des Foto-Wegs (verkleinerte Blobs + Vorschau),
 * Texteingabe, laufende Erkennung, Ergebnis und Meldungen.
 *
 * Der Zustand liegt auf Modulebene: Das `AppSheet` mountet `AIRecipeImport` nur
 * bei offenem Dialog, ein Routenwechsel baut die Startseite ab. Seiten, Eingabe
 * und Ergebnis überdauern beides. Eine laufende Erkennung läuft beim Schließen
 * weiter. Ob der Dialog offen ist, steht ebenfalls hier (`dialogOpen`, das
 * `v-model` des Sheets in `HomeView`); `recognize` liest es beim Ende der
 * Erkennung. Bei geschlossenem Dialog meldet es das Ende über `background`
 * (W.66, `ImportNotice.vue`: Entwurf und Toast).
 * Geleert werden die Seiten erst durch `clearPages` (Import, „Neu“), alles
 * zusammen durch `resetImport` (Logout, Tests).
 */

import { ref } from "vue";
import {
  aiApi,
  aiErrorMessage,
  MAX_PAGES,
  type AIImportResponse,
} from "@/api/ai";
import { ImageResizeError, resizeImage } from "@/js/imageResize";
import { initRecipe } from "@/js/recipes";
import type { ImageOrigin } from "@/js/linkedImage";
import type { Recipe } from "@/types/recipe";

export interface ImportPage {
  id: number;
  /** Verkleinertes JPEG (AI-Aufruf, danach Vorlage am Rezept). */
  blob: Blob;
  /** Object-URL des Vorschaubilds. */
  url: string;
}

/** Herkunft des Ergebnisses: nur der Foto-Weg speichert die Seiten als Vorlage. */
export type ImportSource = "images" | "text";

/** Ende einer Erkennung bei geschlossenem Dialog (nicht nach Abbruch). */
export type BackgroundOutcome =
  | { ok: true; from: ImportSource }
  | { ok: false; from: ImportSource; message: string };

/** Ergebnis für den Editor bzw. Entwurf, von `handOff` übergeben. */
export interface HandedOff {
  recipe: Recipe;
  /** Seiten des Foto-Wegs als Vorlage; leer beim Text-Weg */
  sources: Blob[];
  /** Herkunft des Bilds (URL-Import, W.65); Hinweis im Editor bis zum Speichern */
  imageOrigin: ImageOrigin | null;
}

const pages = ref<ImportPage[]>([]);
let nextId = 1;

/** Aktiver Reiter: 0 = Fotos, 1 = Text oder Link. */
const tab = ref(0);
const textInput = ref("");
const preparing = ref(false);
/** Fortschritt beim Vorbereiten: fertige Seiten von Gesamtzahl der Auswahl. */
const preparingProgress = ref({ done: 0, total: 0 });
/** Hinweise zur letzten Auswahl (fehlgeschlagene Dateien, Kürzung auf 10 Seiten). */
const notices = ref<string[]>([]);
const recognizing = ref(false);
const result = ref<Recipe | null>(null);
const resultFrom = ref<ImportSource | null>(null);
const rawJson = ref<string | null>(null);
/** Herkunft des Bilds im Ergebnis (URL-Import, W.65); für den Hinweis im Editor. */
const imageOrigin = ref<ImageOrigin | null>(null);
const error = ref<string | null>(null);
/** KI-Import-Dialog offen (Sheet in `HomeView`; beim Verlassen der Seite zu). */
const dialogOpen = ref(false);
/** Zuletzt bei geschlossenem Dialog beendete Erkennung; der Empfänger leert es. */
const background = ref<BackgroundOutcome | null>(null);
/** Laufende Erkennung; `null` nach Ende oder Abbruch. */
let controller: AbortController | null = null;

export function useImportPages() {
  const addPage = (blob: Blob, thumbnail: Blob) => {
    pages.value.push({
      id: nextId++,
      blob,
      url: URL.createObjectURL(thumbnail),
    });
  };

  const removePage = (id: number) => {
    const page = pages.value.find((p) => p.id === id);
    if (page) URL.revokeObjectURL(page.url);
    pages.value = pages.value.filter((p) => p.id !== id);
  };

  /** Verschiebt die Seite an Position `to` (Grenzen werden eingehalten). */
  const movePage = (id: number, to: number) => {
    const from = pages.value.findIndex((p) => p.id === id);
    if (from < 0) return;
    const target = Math.min(Math.max(to, 0), pages.value.length - 1);
    if (target === from) return;
    const next = [...pages.value];
    const [page] = next.splice(from, 1);
    next.splice(target, 0, page);
    pages.value = next;
  };

  const clearPages = () => {
    pages.value.forEach((p) => URL.revokeObjectURL(p.url));
    pages.value = [];
  };

  /** Ein alter Befund oder ein altes Ergebnis passt nicht mehr zur geänderten Eingabe. */
  const resetFeedback = () => {
    error.value = null;
    result.value = null;
    resultFrom.value = null;
    rawJson.value = null;
    imageOrigin.value = null;
    notices.value = [];
  };

  /**
   * Nimmt die gewählten Bilder nacheinander auf und verkleinert sie (iOS-Speicher).
   * Scheitert eine Datei, werden die übrigen trotzdem verarbeitet; Fehler und
   * Kürzung über `MAX_PAGES` werden am Ende gesammelt in `notices` gemeldet.
   */
  const addFiles = async (files: File[]) => {
    if (files.length === 0) return;
    resetFeedback();
    const free = Math.max(MAX_PAGES - pages.value.length, 0);
    const accepted = files.slice(0, free);
    const rejected = files.length - accepted.length;
    const messages: string[] = [];

    preparing.value = true;
    preparingProgress.value = { done: 0, total: accepted.length };
    try {
      for (const file of accepted) {
        try {
          const { blob, thumbnail } = await resizeImage(file);
          addPage(blob, thumbnail);
        } catch (err: unknown) {
          messages.push(
            err instanceof ImageResizeError ? err.message : aiErrorMessage(err),
          );
        }
        preparingProgress.value.done++;
      }
    } finally {
      preparing.value = false;
    }
    if (rejected > 0) {
      messages.push(
        `Höchstens ${MAX_PAGES} Seiten je Import: ${rejected} Bild${rejected === 1 ? " wurde" : "er wurden"} nicht übernommen.`,
      );
    }
    notices.value = messages;
  };

  /**
   * Ergebnis übergeben (Editor bzw. Entwurf) und den Import leeren: Seiten,
   * Text, Ergebnis. Die Rohantwort bleibt für Admins zur Fehlersuche stehen.
   * `null` ohne Ergebnis.
   */
  const handOff = (): HandedOff | null => {
    // Blobs vor clearPages() übernehmen
    const handed = pendingResult();
    if (!handed) return null;
    const raw = rawJson.value;
    resetFeedback();
    rawJson.value = raw;
    textInput.value = "";
    clearPages();
    return handed;
  };

  /** Ergebnis wie bei `handOff`, ohne zu leeren; `null` ohne Ergebnis. */
  const pendingResult = (): HandedOff | null => {
    const recipe = result.value;
    const from = resultFrom.value;
    if (!recipe || !from) return null;
    // Nur der Foto-Weg hat eine Vorlage
    const sources = from === "images" ? pages.value.map((p) => p.blob) : [];
    return { recipe, sources, imageOrigin: imageOrigin.value };
  };

  /**
   * Erkennt das Rezept aus den Seiten bzw. dem Text. Ergebnis oder Fehler
   * landen im Zustand; nach `cancelRecognition` wird die Antwort verworfen.
   * Ist der Dialog beim Ende zu, folgt zusätzlich `background`.
   */
  const recognize = async (from: ImportSource) => {
    if (recognizing.value) return;
    if (from === "images" && pages.value.length === 0) return;
    const blobs = pages.value.map((p) => p.blob);
    const text = textInput.value;
    const call = (signal: AbortSignal): Promise<AIImportResponse> =>
      from === "images"
        ? aiApi.importImages(blobs, { signal })
        : aiApi.importText(text, { signal });

    const own = new AbortController();
    controller = own;
    recognizing.value = true;
    error.value = null;
    result.value = null;
    resultFrom.value = null;
    rawJson.value = null;
    imageOrigin.value = null;
    try {
      const data = await call(own.signal);
      if (controller !== own) return;
      rawJson.value = JSON.stringify(data.recipe, null, 2);
      const recipe = initRecipe(data.recipe);
      result.value = recipe;
      resultFrom.value = from;
      // Herkunft liefern URL-, Text- und HTML-Import (W.69); eine Seite gibt
      // es nur bei den Seitenangaben, dort ist der Text die URL
      if (data.image_source && recipe.imageurl) {
        imageOrigin.value = {
          url: recipe.imageurl,
          source: data.image_source,
          pageUrl: data.image_source === "ai" ? "" : text.trim(),
        };
      }
      if (!dialogOpen.value) background.value = { ok: true, from };
    } catch (err: unknown) {
      if (controller !== own) return;
      const message = aiErrorMessage(err);
      error.value = message;
      if (!dialogOpen.value) background.value = { ok: false, from, message };
    } finally {
      if (controller === own) {
        controller = null;
        recognizing.value = false;
      }
    }
  };

  /**
   * Bricht die Anfrage im Client ab: zurück zum Stand vor der Erkennung,
   * Seiten und Text bleiben. Das Backend rechnet weiter (kein Abbruch dort).
   */
  const cancelRecognition = () => {
    if (!controller) return;
    controller.abort();
    controller = null;
    recognizing.value = false;
  };

  /** Alles zurücksetzen (Tests: Modulzustand je Test frisch). */
  const resetImport = () => {
    cancelRecognition();
    clearPages();
    resetFeedback();
    tab.value = 0;
    textInput.value = "";
    preparing.value = false;
    preparingProgress.value = { done: 0, total: 0 };
    dialogOpen.value = false;
    background.value = null;
  };

  return {
    pages,
    tab,
    textInput,
    preparing,
    preparingProgress,
    notices,
    recognizing,
    result,
    resultFrom,
    rawJson,
    imageOrigin,
    error,
    dialogOpen,
    background,
    addPage,
    removePage,
    movePage,
    clearPages,
    resetFeedback,
    handOff,
    pendingResult,
    addFiles,
    recognize,
    cancelRecognition,
    resetImport,
  };
}
