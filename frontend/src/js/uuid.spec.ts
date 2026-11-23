import { afterEach, describe, expect, it, vi } from "vitest";
import { generateUUID, isUuid } from "@/js/uuid";

const V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("generateUUID", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("nutzt crypto.randomUUID, wenn verfügbar", () => {
    const randomUUID = vi.fn(() => "11111111-1111-4111-8111-111111111111");
    vi.stubGlobal("crypto", { randomUUID });
    expect(generateUUID()).toBe("11111111-1111-4111-8111-111111111111");
    expect(randomUUID).toHaveBeenCalledTimes(1);
  });

  it("ohne crypto.randomUUID: gültige v4-UUID aus dem Rückfall", () => {
    vi.stubGlobal("crypto", {});
    const a = generateUUID();
    expect(a).toMatch(V4);
    expect(generateUUID()).not.toBe(a);
  });
});

describe("isUuid", () => {
  it.each([
    ["11111111-1111-4111-8111-111111111111", true],
    ["ABCDEF01-2345-6789-ABCD-EF0123456789", true],
    ["00000000-0000-0000-0000-000000000000", false],
    ["alt", false],
    ["11111111-1111-4111-8111-11111111111", false],
    [undefined, false],
    [42, false],
  ])("%s → %s", (value, expected) => {
    expect(isUuid(value)).toBe(expected);
  });
});
