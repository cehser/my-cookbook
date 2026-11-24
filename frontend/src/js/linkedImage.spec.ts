import { describe, expect, it } from "vitest";
import type { Recipe } from "@/types/recipe";
import { dropLinkForSave, imageOriginText } from "./linkedImage";

const LINK = "https://example.org/a.jpg";
const linked = () => ({ recipe_uuid: "r1", imageurl: LINK }) as Recipe;

describe("imageOriginText (W.65)", () => {
  const PAGE = "https://www.chefkoch.de/rezepte/1/x.html";
  it.each([
    ["jsonld", PAGE, "Bild aus den Seitenangaben von chefkoch.de"],
    [
      "og",
      "https://rezepte.example/a",
      "Bild aus den Seitenangaben von rezepte.example",
    ],
    ["og", "kein link", "Bild aus den Seitenangaben"],
    ["ai", PAGE, "Bild von der KI gefunden"],
  ] as const)("%s, %s", (source, pageUrl, text) => {
    expect(imageOriginText({ url: LINK, source, pageUrl })).toBe(text);
  });
});

describe("dropLinkForSave (U.25)", () => {
  it("Foto geändert: Link sofort leer, nach Erfolg bleibt er leer", async () => {
    const recipe = linked();
    const settle = dropLinkForSave(recipe, true);
    expect(recipe.imageurl).toBeNull();
    await expect(settle(Promise.resolve("saved"))).resolves.toBe("saved");
    expect(recipe.imageurl).toBeNull();
  });

  it("Speichern scheitert (leeres Ergebnis): Link zurück", async () => {
    const recipe = linked();
    const settle = dropLinkForSave(recipe, true);
    await expect(settle(Promise.resolve(null))).resolves.toBeNull();
    expect(recipe.imageurl).toBe(LINK);
  });

  it("Speichern wirft: Link zurück, Ausnahme geht weiter", async () => {
    const recipe = linked();
    const settle = dropLinkForSave(recipe, true);
    const error = new Error("kaputt");
    await expect(settle(Promise.reject(error))).rejects.toBe(error);
    expect(recipe.imageurl).toBe(LINK);
  });

  it("inzwischen anders gesetzter Link bleibt", async () => {
    const recipe = linked();
    const settle = dropLinkForSave(recipe, true);
    recipe.imageurl = "https://example.org/neu.jpg";
    await settle(Promise.resolve(null));
    expect(recipe.imageurl).toBe("https://example.org/neu.jpg");
  });

  it("ohne Foto-Änderung bzw. ohne Link: nichts geändert", async () => {
    const recipe = linked();
    await dropLinkForSave(recipe, false)(Promise.resolve(null));
    expect(recipe.imageurl).toBe(LINK);
    const plain = { recipe_uuid: "r2", imageurl: undefined } as Recipe;
    await dropLinkForSave(plain, true)(Promise.resolve(null));
    expect(plain.imageurl).toBeUndefined();
  });
});
