/**
 * Mengen als Text lesen und schreiben (Konzept Editor 4.2, D7): Komma und
 * Punkt als Dezimaltrenner, Brüche („1/2“, „1 1/2“) und Bruchzeichen („½“,
 * „1½“, „1 ½“). Leer ergibt `null`. Genutzt von „Ergibt“ (U.5) und den
 * Zutatenmengen (U.6).
 */

export type ParsedQuantity = { ok: true; value: number | null } | { ok: false };

const VULGAR: Record<string, number> = {
  "½": 1 / 2,
  "⅓": 1 / 3,
  "⅔": 2 / 3,
  "¼": 1 / 4,
  "¾": 3 / 4,
  "⅕": 1 / 5,
  "⅛": 1 / 8,
  "⅜": 3 / 8,
  "⅝": 5 / 8,
  "⅞": 7 / 8,
};

const VULGAR_CLASS = Object.keys(VULGAR).join("");
const RE_VULGAR = new RegExp(`^(?:(\\d+) ?)?([${VULGAR_CLASS}])$`);
const RE_FRACTION = /^(?:(\d+) )?(\d+)\/(\d+)$/;
const RE_DECIMAL = /^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/;

/** Hinweis bei unlesbarer Eingabe, für alle Mengenfelder gleich */
export const QUANTITY_HINT = "Zahl, z. B. 1,5 oder 1/2";

export function parseQuantity(input: string): ParsedQuantity {
  const s = input.trim().replace(/\s+/g, " ");
  if (!s) return { ok: true, value: null };

  const vulgar = RE_VULGAR.exec(s);
  if (vulgar) {
    const whole = vulgar[1] ? Number(vulgar[1]) : 0;
    return { ok: true, value: whole + VULGAR[vulgar[2]!]! };
  }

  const fraction = RE_FRACTION.exec(s);
  if (fraction) {
    const den = Number(fraction[3]);
    if (den === 0) return { ok: false };
    const whole = fraction[1] ? Number(fraction[1]) : 0;
    return { ok: true, value: whole + Number(fraction[2]) / den };
  }

  if (RE_DECIMAL.test(s)) {
    return { ok: true, value: Number(s.replace(",", ".")) };
  }
  return { ok: false };
}

/** Brüche der Anzeige (U.26), ohne Achtel und Fünftel */
const DISPLAY_FRACTIONS: ReadonlyArray<readonly [number, string]> = [
  [1 / 4, "¼"],
  [1 / 3, "⅓"],
  [1 / 2, "½"],
  [2 / 3, "⅔"],
  [3 / 4, "¾"],
];

/**
 * Abstand, bis zu dem ein Bruchteil als Bruch gilt (einschließlich).
 * Gespeicherte Drittel („0,33“, „0,667“) weichen nach dem Umrechnen bis
 * Faktor 6 höchstens um 0,02 ab; darüber bewusst nicht mehr (0,33 × 7 =
 * 2,31 → „2,3“), eine größere Toleranz finge runde Dezimalwerte ein. Die
 * nächsten Nachbarn (¼ und ⅓) liegen 0,083 auseinander, 0,3, 0,4, 0,6,
 * 0,7 bleiben mit ≥ 0,033 Abstand dezimal. Gilt auch ohne Umrechnen:
 * Gespeichertes 0,33 erscheint als ⅓, 0,98 als 1, 0,23 als ¼.
 */
export const FRACTION_TOLERANCE = 0.02;

/** Zuschlag gegen Fließkomma: 0,27 − 0,25 ist 0,020000000000000018 */
const EPSILON = 1e-9;
const TOLERANCE = FRACTION_TOLERANCE + EPSILON;

/**
 * Ab hier dezimal: Die Anzeige rundet auf zwei signifikante Stellen, ab 10
 * gibt es also keine Nachkommastellen mehr („13 g“); ein Bruch wäre dort
 * genauer als jede andere Menge. Werte ab 10 sind zudem meist g oder ml.
 */
export const FRACTION_LIMIT = 10;

export interface ScaledAmountOptions {
  /** Brüche statt Dezimalzahl (Standard). `false`: wie vor U.26 */
  fractions?: boolean;
}

/** „1½“, „⅓“, „2“ oder `null`, wenn der Wert keinem Bruch entspricht */
function asFraction(value: number): string | null {
  if (!(value > 0) || value + FRACTION_TOLERANCE >= FRACTION_LIMIT) {
    return null;
  }
  const whole = Math.floor(value);
  const rest = value - whole;
  if (rest <= TOLERANCE) {
    return whole > 0 ? String(whole) : null;
  }
  if (1 - rest <= TOLERANCE) return String(whole + 1);
  const hit = DISPLAY_FRACTIONS.find(([f]) => Math.abs(rest - f) <= TOLERANCE);
  if (!hit) return null;
  return `${whole > 0 ? whole : ""}${hit[1]}`;
}

const RE_DISPLAY_FRACTION = new RegExp(
  `[${DISPLAY_FRACTIONS.map(([, s]) => s).join("")}]`,
);

/** Enthält die Anzeige ein Bruchzeichen (dann Dezimalzahl für Screenreader)? */
export function hasFraction(text: string): boolean {
  return RE_DISPLAY_FRACTION.test(text);
}

/**
 * Umgerechnete Menge für die Anzeige (Rezeptansicht, PDF). Unter 10 als
 * Bruch, wenn sie innerhalb von ±0,02 auf ½ ⅓ ⅔ ¼ ¾ oder eine ganze Zahl
 * fällt („1½“, „⅓“, „2“); sonst auf zwei signifikante Stellen gerundet,
 * deutsches Format („1,5“, „1.200“). Geprüft wird vor dem Runden
 * (1/3 × 3 ist nicht genau 1). Keine Zahl → leer.
 */
export function formatScaledAmount(
  amount: number | null | undefined,
  factor = 1,
  options: ScaledAmountOptions = {},
): string {
  if (typeof amount !== "number" || !Number.isFinite(amount)) return "";
  const value = amount * factor;
  if (options.fractions !== false) {
    const fraction = asFraction(value);
    if (fraction) return fraction;
  }
  const rounded = parseFloat(value.toPrecision(2));
  return rounded.toLocaleString("de-DE", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

/** Zahl für ein Eingabefeld: Komma als Trenner, höchstens drei Nachkommastellen. */
export function formatQuantity(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "";
  }
  return String(Number(value.toFixed(3))).replace(".", ",");
}
