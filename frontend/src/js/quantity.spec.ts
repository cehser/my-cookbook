import { describe, expect, it } from "vitest";
import { formatQuantity, parseQuantity } from "@/js/quantity";

describe("parseQuantity", () => {
  it.each([
    ["1,5", 1.5],
    ["1.5", 1.5],
    [",5", 0.5],
    ["4", 4],
    ["  12  ", 12],
    ["0", 0],
    ["½", 0.5],
    ["¼", 0.25],
    ["¾", 0.75],
    ["1½", 1.5],
    ["1 ½", 1.5],
    ["1/2", 0.5],
    ["3/4", 0.75],
    ["1 1/2", 1.5],
    ["2  1/4", 2.25],
  ])("„%s“ ergibt %s", (input, value) => {
    const r = parseQuantity(input);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value).toBeCloseTo(value);
  });

  it("⅓ und ⅔ als Drittel", () => {
    const r = parseQuantity("⅔");
    expect(r.ok && r.value).toBeCloseTo(2 / 3);
  });

  it.each(["", "   "])("leer („%s“) ergibt null", (input) => {
    expect(parseQuantity(input)).toEqual({ ok: true, value: null });
  });

  it.each(["abc", "1,5,5", "1/0", "-2", "2-3", "1 /2", "½½", "1,", "e5"])(
    "„%s“ ist nicht lesbar",
    (input) => {
      expect(parseQuantity(input)).toEqual({ ok: false });
    },
  );
});

describe("formatQuantity", () => {
  it.each([
    [1.5, "1,5"],
    [4, "4"],
    [1 / 3, "0,333"],
    [null, ""],
    [undefined, ""],
    [Number.NaN, ""],
  ])("%s → „%s“", (value, text) => {
    expect(formatQuantity(value)).toBe(text);
  });

  it("Rundweg: formatiert gelesen ergibt denselben Wert", () => {
    const r = parseQuantity(formatQuantity(2.25));
    expect(r).toEqual({ ok: true, value: 2.25 });
  });
});
