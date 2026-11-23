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

/**
 * Umgerechnete Menge für die Anzeige (Rezeptansicht, PDF): auf zwei
 * signifikante Stellen gerundet, deutsches Format („1,5“, „1.200“). Keine
 * Zahl → unverändert (leer).
 */
export function formatScaledAmount(
  amount: number | null | undefined,
  factor = 1,
): string {
  if (typeof amount !== "number" || !Number.isFinite(amount)) return "";
  const rounded = parseFloat((amount * factor).toPrecision(2));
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
