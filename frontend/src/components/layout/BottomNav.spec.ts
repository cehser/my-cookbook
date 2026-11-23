import { describe, expect, it, vi } from "vitest";
import { mount, RouterLinkStub } from "@vue/test-utils";
import { ref } from "vue";

const pending = vi.hoisted(() => ({ count: null as { value: number } | null }));

vi.mock("vue-router", () => ({ useRoute: () => ({ name: "Gallery" }) }));
vi.mock("@/composables/usePendingUsers", () => ({
  usePendingUsers: () => ({ pendingCount: pending.count }),
}));

import BottomNav from "./BottomNav.vue";

function render(count: number) {
  pending.count = ref(count);
  return mount(BottomNav, {
    global: { stubs: { RouterLink: RouterLinkStub } },
  });
}

describe("BottomNav", () => {
  it("zeigt den Zähler wartender Nutzer am Profil-Tab", () => {
    const w = render(2);
    const badges = w.findAll(".bottom-nav-badge");
    expect(badges).toHaveLength(1);
    expect(badges[0]!.text()).toBe("2");
    const profile = w
      .findAllComponents(RouterLinkStub)
      .find((l) => l.props("to") === "/settings")!;
    expect(profile.find(".bottom-nav-badge").exists()).toBe(true);
    expect(profile.text()).toContain("2 warten auf Freigabe");
    w.unmount();
  });

  it("ohne Zähler bei 0 (kein Admin, offline, Fehler)", () => {
    const w = render(0);
    expect(w.find(".bottom-nav-badge").exists()).toBe(false);
    expect(w.text()).not.toContain("warten auf Freigabe");
    w.unmount();
  });
});
