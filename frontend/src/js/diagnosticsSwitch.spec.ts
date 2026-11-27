import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Router } from "vue-router";
import {
  DIAGNOSTICS_KEY,
  diagnosticsEnabled,
  initDiagnostics,
  setDiagnosticsEnabled,
} from "./diagnosticsSwitch";
import { diagnosticsRunning, stopDiagnostics } from "./diagnostics";

function fakeRouter() {
  const remove = vi.fn();
  const router = { afterEach: vi.fn(() => remove) };
  return {
    router: router as unknown as Router,
    afterEach: router.afterEach,
    remove,
  };
}

describe("diagnosticsSwitch (W.101)", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    stopDiagnostics();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it("aus: kein Listener, kein Router-Hook", async () => {
    const add = vi.spyOn(window, "addEventListener");
    const addDoc = vi.spyOn(document, "addEventListener");
    const { router, afterEach } = fakeRouter();

    await initDiagnostics(router);

    expect(diagnosticsEnabled()).toBe(false);
    expect(diagnosticsRunning()).toBe(false);
    expect(afterEach).not.toHaveBeenCalled();
    expect(add).not.toHaveBeenCalled();
    expect(addDoc).not.toHaveBeenCalled();
  });

  it("an (localStorage): startet beim Einbinden", async () => {
    localStorage.setItem(DIAGNOSTICS_KEY, "1");
    const add = vi.spyOn(window, "addEventListener");
    const { router, afterEach } = fakeRouter();

    await initDiagnostics(router);

    expect(diagnosticsRunning()).toBe(true);
    expect(afterEach).toHaveBeenCalledTimes(1);
    expect(add).toHaveBeenCalledWith("popstate", expect.any(Function), true);
  });

  it("Schalter: speichert je Gerät, startet und stoppt sofort", async () => {
    const remove = vi.spyOn(window, "removeEventListener");
    const fake = fakeRouter();
    await initDiagnostics(fake.router);

    await setDiagnosticsEnabled(true);
    expect(localStorage.getItem(DIAGNOSTICS_KEY)).toBe("1");
    expect(diagnosticsRunning()).toBe(true);
    expect(fake.afterEach).toHaveBeenCalledTimes(1);

    await setDiagnosticsEnabled(false);
    expect(localStorage.getItem(DIAGNOSTICS_KEY)).toBeNull();
    expect(diagnosticsRunning()).toBe(false);
    expect(fake.remove).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith("popstate", expect.any(Function), true);
  });
});
