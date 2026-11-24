/**
 * Nur Tests: exklusiver Fake-LockManager mit `ifAvailable` (happy-dom hat
 * keinen `navigator.locks`). `holdElsewhere` belegt den Lock wie ein anderer
 * Tab, bis `release` aufgerufen wird. Ohne `ifAvailable` wird gewartet.
 * Entfernen mit `uninstallLocks` (in `afterEach`).
 */

type Callback = (lock: { name: string } | null) => Promise<unknown>;

export interface FakeLocks {
  /** Namen aller Anfragen mit ihren Optionen */
  requests: { name: string; ifAvailable: boolean }[];
  /** Wird der Lock `name` gerade gehalten? */
  held: (name: string) => boolean;
  /** Lock wie ein anderer Tab belegen; liefert die Freigabe. */
  holdElsewhere: (name: string) => () => void;
}

export function installLocks(): FakeLocks {
  const holders = new Map<string, Promise<unknown>>();
  const requests: FakeLocks["requests"] = [];

  async function request(
    name: string,
    opts: { ifAvailable?: boolean },
    fn: Callback,
  ): Promise<unknown> {
    requests.push({ name, ifAvailable: opts.ifAvailable === true });
    while (holders.has(name)) {
      if (opts.ifAvailable) return fn(null);
      await holders.get(name)!.catch(() => undefined);
    }
    const run = Promise.resolve().then(() => fn({ name }));
    holders.set(name, run);
    try {
      return await run;
    } finally {
      holders.delete(name);
    }
  }

  const locks: FakeLocks = {
    requests,
    held: (name) => holders.has(name),
    holdElsewhere(name) {
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      void request(name, {}, () => gate);
      return release;
    },
  };
  Object.defineProperty(navigator, "locks", {
    configurable: true,
    value: { request },
  });
  return locks;
}

export function uninstallLocks(): void {
  Reflect.deleteProperty(navigator, "locks");
}
