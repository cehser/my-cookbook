import { onTestReset } from "@/js/testReset";

/** Single-Flight: höchstens ein Lauf zur Zeit (W.93). */
export interface Flight<T> {
  /**
   * Läuft schon ein Lauf, teilt der Aufruf dessen Ergebnis (`start` wird
   * dann nicht genutzt) und bestellt mit `again` einen Nachlauf. Sonst
   * startet er `start`.
   */
  run(start: () => Promise<T>): Promise<T>;
  /** Laufender Lauf oder `null` */
  readonly current: Promise<T> | null;
  /** Nachlauf bestellen, falls gerade ein Lauf läuft (ohne zu warten). */
  requestRerun(): void;
}

export interface FlightOptions<T> {
  /**
   * Mit Nachlauf: Ein Aufruf während eines Laufs startet danach genau einen
   * weiteren Durchgang, sofern `again` mit dem Ergebnis des letzten
   * Durchgangs zustimmt. Ohne `again` teilt der Aufruf nur das Ergebnis.
   */
  again?: (result: T) => boolean;
}

/**
 * Single-Flight auf Modulebene bzw. je Store. Jeder Lauf hält seinen
 * Nachlauf-Merker selbst, und nur der aktuelle Lauf räumt `current`: Ein
 * in Specs zurückgesetzter alter Lauf (`onTestReset`) stört einen neuen
 * nicht. In Produktion gibt es nur den aktuellen Lauf.
 */
export function createFlight<T>(options: FlightOptions<T> = {}): Flight<T> {
  const { again } = options;
  let current: { promise: Promise<T>; rerun: boolean } | null = null;

  const flight: Flight<T> = {
    run(start) {
      if (current) {
        if (again) current.rerun = true;
        return current.promise;
      }
      const own: { promise: Promise<T>; rerun: boolean } = {
        promise: Promise.resolve() as Promise<T>,
        rerun: false,
      };
      current = own;
      own.promise = (async () => {
        try {
          let result: T;
          do {
            own.rerun = false;
            result = await start();
          } while (own.rerun && again?.(result));
          return result;
        } finally {
          if (current === own) current = null;
        }
      })();
      return own.promise;
    },
    get current() {
      return current?.promise ?? null;
    },
    requestRerun() {
      if (current && again) current.rerun = true;
    },
  };
  onTestReset(() => {
    current = null;
  });
  return flight;
}
