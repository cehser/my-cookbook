/**
 * Minimale Typen für pdfmake 0.3 (Browser-Build). pdfmake bringt keine
 * eigenen Typen mit; `@types/pdfmake` beschreibt 0.2. Nur was
 * `js/pdfRenderer.ts` nutzt.
 */
declare module "pdfmake/build/pdfmake" {
  interface FontDescriptor {
    normal: string;
    bold?: string;
    italics?: string;
    bolditalics?: string;
  }
  interface OutputDocument {
    getBlob(): Promise<Blob>;
  }
  interface PdfMake {
    setFonts(fonts: Record<string, FontDescriptor>): void;
    setUrlAccessPolicy(callback: (url: string) => boolean): void;
    createPdf(docDefinition: object, options?: object): OutputDocument;
  }
  const pdfMake: PdfMake;
  // Modul des Pakets exportiert default (UMD-Build)
  // eslint-disable-next-line no-restricted-exports
  export default pdfMake;
}
