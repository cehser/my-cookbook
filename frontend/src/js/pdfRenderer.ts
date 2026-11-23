import pdfMake from "pdfmake/build/pdfmake";
import interRegular from "@/assets/fonts/Inter-Regular.ttf?url";
import interBold from "@/assets/fonts/Inter-Bold.ttf?url";
import { PDF_FONT, type PdfDocDefinition } from "./recipePdf";

/**
 * Erzeugt das PDF mit pdfmake. Nur per `import()` laden (eigener Chunk
 * `pdfRenderer-*.js`, nicht im Precache, Runtime-Cache `pdf-export`).
 * Die Schriften (Inter, OFL) holt pdfmake per `fetch` von der eigenen
 * Origin; der Service Worker cacht sie zur Laufzeit.
 */

const absolute = (url: string) => new URL(url, location.href).href;

pdfMake.setFonts({
  [PDF_FONT]: {
    normal: absolute(interRegular),
    bold: absolute(interBold),
    // keine Kursivschnitte: fällt auf die geraden Schnitte zurück
    italics: absolute(interRegular),
    bolditalics: absolute(interBold),
  },
});
// Nur eigene Dateien nachladen (Schriften); Bilder kommen als Data-URL
pdfMake.setUrlAccessPolicy((url) => new URL(url).origin === location.origin);

export function renderPdf(definition: PdfDocDefinition): Promise<Blob> {
  return pdfMake.createPdf(definition).getBlob();
}
