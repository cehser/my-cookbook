import { describe, expect, it } from "vitest";
import { usesAppShell } from "./swNavigation";

describe("SPA-Rückfall des Service Workers (W.70)", () => {
  it.each([
    ["/api/v1/images/0b1c2d3e-0000-4000-8000-000000000001", false],
    ["/api/v1/images/0b1c2d3e-0000-4000-8000-000000000001/thumbnail", false],
    ["/api/health", false],
    ["/", true],
    ["/recipe/0b1c2d3e-0000-4000-8000-000000000001", true],
    ["/edit/x", true],
    ["/share/abc", true],
    ["/apifoo", true],
  ])("%s → App: %s", (path, expected) => {
    expect(usesAppShell(path)).toBe(expected);
  });
});
