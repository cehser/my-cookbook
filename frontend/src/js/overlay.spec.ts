import { afterEach, describe, expect, it } from "vitest";
import {
  SWIPE_DISTANCE,
  lockScroll,
  swipeDismisses,
  trapTab,
  unlockScroll,
} from "./overlay";

describe("swipeDismisses", () => {
  it("langer Zug schließt, auch langsam", () => {
    expect(swipeDismisses(SWIPE_DISTANCE, 2000)).toBe(true);
  });
  it("kurzer, schneller Wisch schließt", () => {
    expect(swipeDismisses(40, 50)).toBe(true);
  });
  it("kurzer, langsamer Zug schließt nicht", () => {
    expect(swipeDismisses(60, 600)).toBe(false);
  });
  it("Zittern und Zug nach oben schließen nicht", () => {
    expect(swipeDismisses(10, 5)).toBe(false);
    expect(swipeDismisses(-200, 100)).toBe(false);
  });
  it("Dauer 0 ohne Division durch 0", () => {
    expect(swipeDismisses(50, 0)).toBe(true);
  });
});

describe("lockScroll", () => {
  afterEach(() => (document.body.style.overflow = ""));

  it("zählt verschachtelte Sperren und stellt den alten Wert her", () => {
    document.body.style.overflow = "auto";
    lockScroll();
    lockScroll();
    unlockScroll();
    expect(document.body.style.overflow).toBe("hidden");
    unlockScroll();
    expect(document.body.style.overflow).toBe("auto");
    unlockScroll(); // überzählig: keine Wirkung
    expect(document.body.style.overflow).toBe("auto");
  });
});

describe("trapTab", () => {
  it("holt den Fokus von außen herein", () => {
    document.body.innerHTML =
      '<button id="out"></button><div id="root"><button id="a"></button><button id="b" disabled></button></div>';
    const root = document.getElementById("root")!;
    document.getElementById("out")!.focus();
    const ev = new KeyboardEvent("keydown", { key: "Tab" });
    expect(trapTab(root, ev)).toBe(true);
    expect(document.activeElement?.id).toBe("a");
    expect(trapTab(root, new KeyboardEvent("keydown", { key: "x" }))).toBe(
      false,
    );
  });
});
