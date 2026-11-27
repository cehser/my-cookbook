import { vi } from "vitest";

/**
 * Ersatz für `@/js/idbUpdate` in Specs, die IndexedDB als Map nachbilden
 * (W.86). Wie die echte Transaktion: Lesen, Ändern und Schreiben bzw.
 * Löschen in einem Zug, ohne `await` dazwischen. Nutzung:
 * `vi.mock("@/js/idbUpdate", async () => (await import("@/test/fakeIdbUpdate")).fakeIdbUpdate(map))`
 */
export function fakeIdbUpdate(data: Map<string, unknown>) {
  return {
    updateOrDelete: vi.fn(
      async (key: string, fn: (old: unknown) => unknown): Promise<void> => {
        const next = fn(structuredClone(data.get(key)));
        if (next === undefined) data.delete(key);
        else data.set(key, structuredClone(next));
      },
    ),
  };
}
