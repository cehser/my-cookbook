import { describe, expect, it, vi } from "vitest";
import { createFlight } from "@/js/singleFlight";
import { runTestResets } from "@/js/testReset";

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((res) => (resolve = res));
  return { promise, resolve };
}

describe("createFlight", () => {
  it("ohne again: Aufrufer teilen den laufenden Lauf, kein Nachlauf", async () => {
    const flight = createFlight<number>();
    const answer = deferred<number>();
    const first = vi.fn(() => answer.promise);
    const second = vi.fn(async () => 2);

    const a = flight.run(first);
    const b = flight.run(second);
    expect(flight.current).toBe(a);
    answer.resolve(1);

    expect(await a).toBe(1);
    expect(await b).toBe(1);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
    expect(flight.current).toBeNull();
  });

  it("mit again: Aufrufe während des Laufs ergeben genau einen Nachlauf", async () => {
    const flight = createFlight<boolean>({ again: (ran) => ran });
    const answer = deferred<boolean>();
    const start = vi
      .fn<() => Promise<boolean>>()
      .mockReturnValueOnce(answer.promise)
      .mockResolvedValue(true);

    const a = flight.run(start);
    void flight.run(start);
    flight.requestRerun();
    answer.resolve(true);

    expect(await a).toBe(true);
    expect(start).toHaveBeenCalledTimes(2);
  });

  it("again lehnt ab: kein Nachlauf", async () => {
    const flight = createFlight<boolean>({ again: (ran) => ran });
    const answer = deferred<boolean>();
    const start = vi.fn(() => answer.promise);

    const a = flight.run(start);
    void flight.run(start);
    answer.resolve(false);

    expect(await a).toBe(false);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it("Fehler beendet den Lauf, der nächste Aufruf startet neu", async () => {
    const flight = createFlight<number>();
    await expect(
      flight.run(() => Promise.reject(new Error("weg"))),
    ).rejects.toThrow("weg");
    expect(flight.current).toBeNull();
    expect(await flight.run(async () => 3)).toBe(3);
  });

  it("nach runTestResets: neuer Lauf statt Anhängen; Ende des alten räumt ihn nicht", async () => {
    const flight = createFlight<number>({ again: () => true });
    const oldAnswer = deferred<number>();
    const oldStart = vi.fn(() => oldAnswer.promise);
    const old = flight.run(oldStart);

    runTestResets();
    const newAnswer = deferred<number>();
    const fresh = flight.run(() => newAnswer.promise);
    expect(fresh).not.toBe(old);

    // Der alte Lauf endet ohne Nachlauf und lässt den neuen stehen
    oldAnswer.resolve(1);
    expect(await old).toBe(1);
    expect(oldStart).toHaveBeenCalledTimes(1);
    expect(flight.current).toBe(fresh);

    newAnswer.resolve(2);
    expect(await fresh).toBe(2);
    expect(flight.current).toBeNull();
  });
});
