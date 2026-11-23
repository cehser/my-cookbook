import { ref, watch } from "vue";
import { QUANTITY_HINT, formatQuantity, parseQuantity } from "@/js/quantity";

interface QuantityInputOptions {
  /** Zusätzliche Prüfung eines lesbaren Werts: Hinweistext oder "" */
  validate?: (value: number | null) => string;
  /** Neuer gültiger Wert, nur wenn er vom aktuellen abweicht */
  onValue: (value: number | null) => void;
}

/**
 * Mengenfeld als Text (Konzept Editor 4.2, D7): Komma, Punkt und Brüche über
 * `js/quantity.ts`, leer ergibt `null`. Unlesbares markiert `error` und wird
 * nicht übernommen; der Text bleibt bis zur Korrektur. Ändert sich der Wert
 * von außen (Rückgängig, Verwerfen), zieht das Feld nach, sofern es nicht
 * schon denselben Wert zeigt. Genutzt von „Ergibt“ und den Zutatenmengen.
 */
export function useQuantityInput(
  current: () => number | null,
  options: QuantityInputOptions,
) {
  const text = ref(formatQuantity(current()));
  const error = ref("");

  watch(current, (value) => {
    const parsed = parseQuantity(text.value);
    if (!parsed.ok || parsed.value !== value) {
      text.value = formatQuantity(value);
      error.value = "";
    }
  });

  function onInput(ev: Event) {
    text.value = (ev.target as HTMLInputElement).value;
    const parsed = parseQuantity(text.value);
    if (!parsed.ok) {
      error.value = QUANTITY_HINT;
      return;
    }
    error.value = options.validate?.(parsed.value) ?? "";
    if (error.value) return;
    if (parsed.value !== current()) options.onValue(parsed.value);
  }

  return { text, error, onInput };
}
