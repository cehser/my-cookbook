/**
 * Nur Tests: exklusiver Fake-LockManager (happy-dom hat keinen `navigator.locks`).
 * Warteschlange je Name, Freigabe auch bei Exception. Unterstützt
 *  - Aufruf mit oder ohne Optionen,
 *  - `ifAvailable` (belegt: Callback sofort mit `null`),
 *  - `signal` (abgebrochene Anfrage verlässt die Warteschlange, Promise wird mit
 *    `AbortError` abgelehnt; bereits gewährt: wirkungslos),
 *  - `holdElsewhere` (Lock wie ein anderer Tab belegen).
 * Entfernen mit `uninstallLocks` (in `afterEach`).
 */

type Callback = (lock: { name: string } | null) => Promise<unknown>;
type Options = { ifAvailable?: boolean; signal?: AbortSignal };

export interface FakeLocks {
  /** Alle Anfragen mit ihren Optionen, in Aufrufreihenfolge */
  requests: { name: string; ifAvailable: boolean }[];
  /** Namen aller Anfragen, in Aufrufreihenfolge */
  names: string[];
  /** Wird der Lock `name` gerade gehalten? Ohne Name: irgendeiner. */
  held: (name?: string) => boolean;
  /** Anzahl wartender Anfragen für `name`; ohne Name: alle. */
  queued: (name?: string) => number;
  /** Lock wie ein anderer Tab belegen; liefert die Freigabe. */
  holdElsewhere: (name: string) => () => void;
  /** Dieselbe Funktion wie `navigator.locks.request`, für Tests direkt nutzbar. */
  request: (
    name: string,
    optsOrFn: Options | Callback,
    maybeFn?: Callback,
  ) => Promise<unknown>;
}

interface Entry {
  fn: Callback;
  start: (p: Promise<unknown>) => void;
}

export function installLocks(): FakeLocks {
  const holding = new Set<string>();
  const queues = new Map<string, Entry[]>();
  const requests: FakeLocks["requests"] = [];
  const names: string[] = [];

  const queueOf = (name: string) => {
    let q = queues.get(name);
    if (!q) queues.set(name, (q = []));
    return q;
  };

  const next = (name: string) => {
    if (holding.has(name)) return;
    const entry = queueOf(name).shift();
    if (!entry) return;
    holding.add(name);
    const run = Promise.resolve().then(() => entry.fn({ name }));
    entry.start(run);
    void run
      .catch(() => undefined)
      .finally(() => {
        holding.delete(name);
        next(name);
      });
  };

  function request(
    name: string,
    optsOrFn: Options | Callback,
    maybeFn?: Callback,
  ): Promise<unknown> {
    const opts = typeof optsOrFn === "function" ? {} : optsOrFn;
    const fn = typeof optsOrFn === "function" ? optsOrFn : maybeFn!;
    requests.push({ name, ifAvailable: opts.ifAvailable === true });
    names.push(name);
    if (opts.ifAvailable && (holding.has(name) || queueOf(name).length > 0)) {
      return Promise.resolve().then(() => fn(null));
    }
    return new Promise((resolve, reject) => {
      const entry: Entry = { fn, start: (p) => p.then(resolve, reject) };
      opts.signal?.addEventListener("abort", () => {
        const q = queueOf(name);
        const i = q.indexOf(entry);
        if (i < 0) return; // schon gewährt: Abbruch wirkungslos
        q.splice(i, 1);
        reject(new DOMException("aborted", "AbortError"));
      });
      queueOf(name).push(entry);
      next(name);
    });
  }

  const locks: FakeLocks = {
    requests,
    names,
    request,
    held: (name) => (name === undefined ? holding.size > 0 : holding.has(name)),
    queued: (name) =>
      name === undefined
        ? [...queues.values()].reduce((n, q) => n + q.length, 0)
        : queueOf(name).length,
    holdElsewhere(name) {
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      void request(name, () => gate);
      return release;
    },
  };
  Object.defineProperty(navigator, "locks", {
    configurable: true,
    value: locks,
  });
  return locks;
}

export function uninstallLocks(): void {
  Reflect.deleteProperty(navigator, "locks");
}
