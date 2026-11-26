import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import LocalStatusBadge from "./LocalStatusBadge.vue";
import type { LocalStatus } from "@/js/localStatus";

const render = (status: LocalStatus, extra: Record<string, unknown> = {}) =>
  mount(LocalStatusBadge, { props: { status, ...extra } });

describe("LocalStatusBadge", () => {
  it.each([
    ["pending", "Nur auf diesem Gerät", false],
    ["rejected", "Vom Server abgelehnt", true],
    ["changed", "Geändert auf diesem Gerät", false],
    ["conflict", "Konflikt", true],
    ["gone", "Auf dem Server gelöscht", true],
    ["updateRejected", "Vom Server abgelehnt", true],
  ] as const)("%s: „%s“", (status, text, alert) => {
    const w = render(status);
    expect(w.text()).toBe(text);
    expect(w.classes("local-badge-rejected")).toBe(alert);
  });

  it("abgelehnte Änderung zeigt den Grund des Servers, andere nicht", () => {
    expect(
      render("updateRejected", { reason: "Leeren nicht erlaubt" }).text(),
    ).toBe("Vom Server abgelehnt: Leeren nicht erlaubt");
    expect(render("rejected", { reason: "x" }).text()).toBe(
      "Vom Server abgelehnt",
    );
  });

  it.each(["conflict", "gone", "updateRejected"] as const)(
    "%s mit `actionable`: Knopf, meldet `decide`",
    async (status) => {
      const w = render(status, { actionable: true });
      expect(w.element.tagName).toBe("BUTTON");
      expect(w.attributes("aria-haspopup")).toBe("dialog");
      await w.trigger("click");
      expect(w.emitted("decide")).toHaveLength(1);
    },
  );

  it.each(["pending", "rejected", "changed"] as const)(
    "%s bleibt auch mit `actionable` Text (keine Entscheidung)",
    (status) => {
      expect(render(status, { actionable: true }).element.tagName).toBe("SPAN");
    },
  );
});
