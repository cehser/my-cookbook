import { describe, expect, it } from "vitest";
import { recipeLookupState } from "./recipeLookup";

const state = (
  listSource: "api" | "cache" | "none" | null,
  recipeIds: string[] = ["a"],
  pendingIds: string[] = [],
) => recipeLookupState({ id: "x", recipeIds, pendingIds, listSource });

describe("recipeLookupState (R-09)", () => {
  it("Treffer in der Liste: found, auch vor dem verbindlichen Laden", () => {
    expect(state(null, ["x"])).toBe("found");
    expect(state("api", ["x"])).toBe("found");
  });

  it("vorgemerktes Rezept gilt als gefunden", () => {
    expect(state("api", [], ["x"])).toBe("found");
    expect(state("cache", [], ["x"])).toBe("found");
  });

  it("Liste noch nicht verbindlich geladen: loading statt „nicht gefunden“", () => {
    expect(state(null)).toBe("loading");
  });

  it("Liste von der API ohne Treffer: not-found", () => {
    expect(state("api")).toBe("not-found");
  });

  it("offline bzw. nur Cache ohne Treffer: unavailable", () => {
    expect(state("cache")).toBe("unavailable");
    expect(state("none")).toBe("unavailable");
  });
});
