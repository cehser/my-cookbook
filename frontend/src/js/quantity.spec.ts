import { describe, expect, it } from "vitest";
import {
  formatQuantity,
  formatScaledAmount,
  hasFraction,
  parseQuantity,
} from "@/js/quantity";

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

describe("formatScaledAmount", () => {
  it.each([
    [0.5, "½"],
    [1 / 3, "⅓"],
    [2 / 3, "⅔"],
    [0.25, "¼"],
    [0.75, "¾"],
    [1.5, "1½"],
    [1.25, "1¼"],
    [2 + 2 / 3, "2⅔"],
    [9.75, "9¾"],
    [3, "3"],
  ])("Bruch: %s → „%s“", (amount, text) => {
    expect(formatScaledAmount(amount)).toBe(text);
  });

  it.each([
    // gespeicherte Drittel, umgerechnet; 1/3 × 3 ist nicht genau 1
    [1, 1 / 3, "⅓"],
    [1 / 3, 3, "1"],
    [0.33, 1, "⅓"],
    [0.33, 2, "⅔"],
    [0.33, 6, "2"],
    [0.667, 3, "2"],
    [0.75, 2, "1½"],
    [0.25, 1.5, "0,38"], // ⅓ 0,042 entfernt, zu weit → dezimal
    [0.33, 7, "2,3"], // über Faktor 6 bewusst nicht mehr
    [0.09, 3, "¼"],
  ])("Toleranz: %s × %s → „%s“", (amount, factor, text) => {
    expect(formatScaledAmount(amount, factor)).toBe(text);
  });

  // ±0,02 einschließlich, unabhängig vom Fließkomma-Rest (0,27 − 0,25 >
  // 0,02); je Grenze ein Wert darauf und einer knapp dahinter
  it.each([
    [0.23, "¼"],
    [0.229, "0,23"],
    [0.27, "¼"],
    [0.271, "0,27"],
    [0.48, "½"],
    [0.479, "0,48"],
    [0.52, "½"],
    [0.521, "0,52"],
    [1.48, "1½"],
    [1.479, "1,5"],
    [1.52, "1½"],
    [1.521, "1,5"],
    [0.98, "1"],
    [0.979, "0,98"],
    [1.02, "1"],
    [2.02, "2"],
    [2.98, "3"],
  ])("Grenze: %s → „%s“", (amount, text) => {
    expect(formatScaledAmount(amount)).toBe(text);
  });

  it.each([
    [-0.5, 1, "-0,5"],
    [-1.5, 1, "-1,5"],
    [0.5, 0, "0"],
    [3, 0, "0"],
  ])("negativ bzw. Faktor 0: %s × %s → „%s“", (amount, factor, text) => {
    expect(formatScaledAmount(amount, factor)).toBe(text);
  });

  it.each([
    [0.3, "0,3"],
    [0.4, "0,4"],
    [0.6, "0,6"],
    [0.7, "0,7"],
    [0.2, "0,2"],
    [0.125, "0,13"],
    [1.1, "1,1"],
    [0.01, "0,01"],
    [0, "0"],
  ])("daneben dezimal: %s → „%s“", (amount, text) => {
    expect(formatScaledAmount(amount)).toBe(text);
  });

  it.each([
    [10.5, "11"],
    [12.5, "13"],
    [12.25, "12"],
    [9.99, "10"],
    [1200, "1.200"],
  ])("ab 10 dezimal: %s → „%s“", (amount, text) => {
    expect(formatScaledAmount(amount)).toBe(text);
  });

  it("ohne Brüche wie vor U.26", () => {
    expect(formatScaledAmount(1.5, 1, { fractions: false })).toBe("1,5");
    expect(formatScaledAmount(1, 1 / 3, { fractions: false })).toBe("0,33");
  });

  it.each([null, undefined, Number.NaN, Number.POSITIVE_INFINITY])(
    "%s → leer",
    (amount) => {
      expect(formatScaledAmount(amount)).toBe("");
    },
  );
});

describe("hasFraction", () => {
  it.each([
    ["½", true],
    ["1⅓", true],
    ["1", false],
    ["0,99", false],
    ["-0,5", false],
    ["NaN", false],
    ["", false],
  ])("„%s“ → %s", (text, result) => {
    expect(hasFraction(text)).toBe(result);
  });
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
