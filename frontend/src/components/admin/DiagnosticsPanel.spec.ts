import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";

const toast = vi.hoisted(() => vi.fn());
const copy = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@vueuse/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@vueuse/core")>()),
  useClipboard: () => ({ copy }),
}));
vi.mock("@/js/diagnosticsSwitch", () => ({
  diagnosticsEnabled: vi.fn(() => false),
  setDiagnosticsEnabled: vi.fn(async () => {}),
}));

import {
  diagnosticsEnabled,
  setDiagnosticsEnabled,
} from "@/js/diagnosticsSwitch";
import { diagRecords, type NavRecord } from "@/js/diagnostics";
import { HEADER_VARIANT_KEY, headerVariant } from "@/js/leaveHeader";
import DiagnosticsPanel from "./DiagnosticsPanel.vue";

const record: NavRecord = {
  at: "2026-11-27T15:00:00.000Z",
  trigger: "popstate",
  from: "Recipe:r-1",
  to: "Gallery",
  events: [
    {
      t: 0,
      e: "popstate",
      scrollY: 0,
      view: "recipe-view",
      header: { top: 0, bottom: 48, visible: true },
      label: null,
      restoration: "auto",
    },
  ],
};

describe("DiagnosticsPanel (W.101)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(diagnosticsEnabled).mockReturnValue(false);
  });
  afterEach(() => {
    diagRecords.value = [];
    localStorage.removeItem(HEADER_VARIANT_KEY);
  });

  it("aus und ohne Aufzeichnung: nur der Schalter", () => {
    const w = mount(DiagnosticsPanel);
    const input = w.find<HTMLInputElement>("#diagnostics-switch");
    expect(input.element.checked).toBe(false);
    expect(w.find("label").text()).toBe("Diagnosemodus");
    expect(w.text()).not.toContain("Letzte Aufzeichnungen");
    w.unmount();
  });

  it("Schalter ein: speichert über den Schalter und zeigt den Bereich", async () => {
    const w = mount(DiagnosticsPanel);
    await w.find("#diagnostics-switch").setValue(true);
    expect(setDiagnosticsEnabled).toHaveBeenCalledWith(true);
    expect(w.text()).toContain("Letzte Aufzeichnungen");
    expect(w.text()).toContain("Noch keine Aufzeichnung");
    expect(
      w.findAll("button").every((b) => b.attributes("disabled") !== undefined),
    ).toBe(true);
    w.unmount();
  });

  it("zeigt Aufzeichnungen, kopiert und leert", async () => {
    vi.mocked(diagnosticsEnabled).mockReturnValue(true);
    diagRecords.value = [record];
    const w = mount(DiagnosticsPanel);
    expect(w.find(".diag-report").text()).toContain('"from":"Recipe:r-1"');

    const [copyBtn, clearBtn] = w.findAll("button");
    await copyBtn!.trigger("click");
    await flushPromises();
    expect(copy).toHaveBeenCalledWith(expect.stringContaining('"records"'));
    expect(toast).toHaveBeenCalledWith("Aufzeichnung kopiert", "success");

    await clearBtn!.trigger("click");
    expect(diagRecords.value).toHaveLength(0);
    expect(w.find(".diag-report").exists()).toBe(false);
    w.unmount();
  });

  it("Schalter Stufe 2 (W.104): Vorgabe aus, speichert je Gerät", async () => {
    const w = mount(DiagnosticsPanel);
    const input = w.find<HTMLInputElement>("#header-variant-switch");
    expect(input.element.checked).toBe(false);
    expect(headerVariant()).toBe("stufe1");

    await input.setValue(true);
    expect(localStorage.getItem(HEADER_VARIANT_KEY)).toBe("stufe2");
    expect(headerVariant()).toBe("stufe2");
    w.unmount();

    // neu geöffnet: Stand bleibt, aus setzt zurück
    const again = mount(DiagnosticsPanel);
    const input2 = again.find<HTMLInputElement>("#header-variant-switch");
    expect(input2.element.checked).toBe(true);
    await input2.setValue(false);
    expect(localStorage.getItem(HEADER_VARIANT_KEY)).toBeNull();
    again.unmount();
  });

  it("Kopieren scheitert: Meldung", async () => {
    diagRecords.value = [record];
    copy.mockRejectedValueOnce(new Error("NotAllowedError"));
    const w = mount(DiagnosticsPanel);
    await w.findAll("button")[0]!.trigger("click");
    await flushPromises();
    expect(toast).toHaveBeenCalledWith("Kopieren fehlgeschlagen", "danger");
    w.unmount();
  });
});
