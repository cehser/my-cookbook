import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * `updateOrDelete` (W.86) über einer nachgebildeten Objektablage: Lesen per
 * Request mit `onsuccess`, Schreiben und Löschen gepuffert bis zum Abschluss
 * der Transaktion, ein Abbruch verwirft sie.
 */
const db = vi.hoisted(() => ({ data: new Map<string, unknown>() }));

vi.mock("idb-keyval", () => {
  interface FakeTransaction {
    aborted: boolean;
    writes: [string, unknown][];
    abort: () => void;
  }
  const commit = (tx: FakeTransaction) => {
    if (tx.aborted) throw new Error("aborted");
    for (const [key, value] of tx.writes) {
      if (value === undefined) db.data.delete(key);
      else db.data.set(key, value);
    }
  };
  return {
    createStore: vi.fn(
      () => async (_mode: string, callback: (store: unknown) => unknown) => {
        const transaction: FakeTransaction = {
          aborted: false,
          writes: [],
          abort() {
            this.aborted = true;
          },
        };
        return callback({
          transaction,
          get(key: string) {
            const request: { result?: unknown; onsuccess?: () => void } = {};
            queueMicrotask(() => {
              request.result = structuredClone(db.data.get(key));
              request.onsuccess?.();
            });
            return request;
          },
          put(value: unknown, key: string) {
            transaction.writes.push([key, structuredClone(value)]);
          },
          delete(key: string) {
            transaction.writes.push([key, undefined]);
          },
        });
      },
    ),
    promisifyRequest: vi.fn(async (tx: FakeTransaction) => commit(tx)),
  };
});

import { updateOrDelete } from "@/js/idbUpdate";

beforeEach(() => {
  db.data.clear();
});

describe("updateOrDelete", () => {
  it("schreibt das Ergebnis der Änderungsfunktion auf den gelesenen Wert", async () => {
    db.data.set("k", { n: 1 });
    await updateOrDelete<{ n: number }>("k", (old) => ({ n: old!.n + 1 }));
    expect(db.data.get("k")).toEqual({ n: 2 });
  });

  it("`undefined` löscht den Schlüssel, ohne Eintrag bleibt er weg", async () => {
    db.data.set("k", { n: 1 });
    await updateOrDelete("k", () => undefined);
    expect(db.data.has("k")).toBe(false);
    await updateOrDelete("k", () => undefined);
    expect(db.data.has("k")).toBe(false);
  });

  it("wirft die Änderungsfunktion, wird nichts geschrieben", async () => {
    db.data.set("k", { n: 1 });
    await expect(
      updateOrDelete("k", () => {
        throw new Error("kaputt");
      }),
    ).rejects.toThrow("kaputt");
    expect(db.data.get("k")).toEqual({ n: 1 });
  });
});
