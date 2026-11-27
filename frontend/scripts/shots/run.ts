/**
 * Screenshot-Harness: liefert den Production-Build (`dist/`) statisch aus,
 * beantwortet `/api/v1` per Mock, belegt Sitzung und Vormerkung vor und
 * fotografiert die Szenarien mit einem installierten Browser.
 *
 * Aufruf (aus `frontend/`, vorher `npm run build` aus einem Pfad mit `C:`):
 *   npm run shots -- <szenario|all> [ausgabeordner]
 *   npm run shots -- --list
 * Vorgabe Ausgabeordner: `docs/plans/shots/` (relativ zum Repo).
 * Browser: `SHOTS_BROWSER=<pfad>` oder Kanal `msedge`, sonst `chrome`.
 * Geräte bzw. Themen einschränken: `SHOTS_DEVICES=iphone,iphone-se,desktop`
 * (Schlüssel von `DEVICES`), `SHOTS_THEMES=hell,dunkel`.
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type Page } from "playwright-core";
import { createMockApi } from "./mockApi.ts";
import { scenarios } from "./scenarios/index.ts";
import { applySeed, type BrowserSeed } from "./seed.ts";
import type { DeviceName, Scenario, Seed, Step, Theme } from "./types.ts";

const FRONTEND = resolve(fileURLToPath(import.meta.url), "../../..");
const DIST = join(FRONTEND, "dist");
const REPO = resolve(FRONTEND, "..");
const CLIENT_ID = "shots";

const DEVICES: Record<
  DeviceName,
  {
    viewport: { width: number; height: number };
    deviceScaleFactor: number;
    isMobile: boolean;
    hasTouch: boolean;
  }
> = {
  iphone: {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  },
  // Schmalste Breite der Abnahmen (375 px, iPhone SE/mini)
  "iphone-se": {
    viewport: { width: 375, height: 667 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  },
  desktop: {
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false,
  },
};

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".webp": "image/webp",
};

function log(line: string): void {
  process.stdout.write(`${line}\n`);
}

/**
 * Foto als SVG: Fläche in einer Farbe aus der ID, Kreis, Beschriftung.
 * Querformat 3:2; IDs mit `hoch-` am Anfang im Hochformat 2:3 (W.94).
 */
function photoSvg(id: string): string {
  let hash = 0;
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const hue = hash % 360;
  const [w, h] = id.startsWith("hoch-") ? [400, 600] : [600, 400];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="hsl(${hue} 45% 55%)"/><circle cx="${w / 2}" cy="${h / 2}" r="110" fill="hsl(${(hue + 40) % 360} 55% 70%)"/><text x="30" y="60" font-family="sans-serif" font-size="40" fill="#fff">${id.slice(0, 12)}</text><text x="30" y="${h - 30}" font-family="sans-serif" font-size="40" fill="#fff">unten</text></svg>`;
}

/** Server je Szenario: statisch `dist/`, `/config.js`, Seed-Seite, Mock-API. */
async function startServer(
  scenario: Scenario,
): Promise<{ server: Server; origin: string }> {
  const handle = createMockApi(scenario.seed, scenario.responses);
  let origin = "";
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const path = url.pathname;
    // Fotos (`first_image_id`): erzeugtes SVG, Farbe aus der ID (W.88)
    const image = /^\/api\/v1\/images\/([^/]+)(\/thumbnail)?$/.exec(path);
    if (image && req.method === "GET") {
      res
        .writeHead(200, {
          "Content-Type": MIME[".svg"],
          "Cache-Control": "max-age=31536000, immutable",
        })
        .end(photoSvg(decodeURIComponent(image[1])));
      return;
    }
    if (path.startsWith("/api/v1/")) {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8");
        let body: unknown;
        try {
          body = raw ? JSON.parse(raw) : undefined;
        } catch {
          body = undefined;
        }
        const result = handle(
          req.method ?? "GET",
          path.slice("/api/v1".length),
          body,
        );
        // unref: lange Verzögerungen („läuft noch“) halten den Lauf nicht auf
        setTimeout(() => {
          if (res.destroyed) return;
          if (result.body === undefined) {
            res.writeHead(result.status).end();
          } else {
            res
              .writeHead(result.status, { "Content-Type": "application/json" })
              .end(JSON.stringify(result.body));
          }
        }, result.delayMs).unref();
      });
      return;
    }
    if (path === "/config.js") {
      res.writeHead(200, { "Content-Type": MIME[".js"] }).end(
        `window.__CONFIG__ = ${JSON.stringify({
          OIDC_AUTHORITY: `${origin}/oidc`,
          OIDC_CLIENT_ID: CLIENT_ID,
        })};`,
      );
      return;
    }
    if (path === "/__shots/seed") {
      res
        .writeHead(200, { "Content-Type": MIME[".html"] })
        .end("<!doctype html><title>seed</title>");
      return;
    }
    const file = join(DIST, decodeURIComponent(path));
    const isFile =
      file.startsWith(DIST) && existsSync(file) && statSync(file).isFile();
    // SPA-Fallback wie nginx
    const target = isFile ? file : join(DIST, "index.html");
    res
      .writeHead(200, {
        "Content-Type": MIME[extname(target)] ?? "application/octet-stream",
      })
      .end(readFileSync(target));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { server, origin };
}

/** Seed des Szenarios in localStorage und IndexedDB übersetzen. */
function browserSeed(seed: Seed, origin: string): BrowserSeed {
  const local: Record<string, string> = { ...seed.localStorage };
  const user = seed.user;
  if (user) {
    const now = Math.floor(Date.now() / 1000);
    local[`oidc.user:${origin}/oidc:${CLIENT_ID}`] = JSON.stringify({
      id_token: "shots",
      access_token: "shots",
      refresh_token: "shots",
      token_type: "Bearer",
      scope: "openid profile email offline_access",
      profile: {
        sub: user.sub,
        name: user.name,
        iss: `${origin}/oidc`,
        aud: CLIENT_ID,
      },
      expires_at: now + 3600,
    });
    local["my-cookbook-role"] = JSON.stringify({
      sub: user.sub,
      role: user.role,
    });
  }
  const idb: Record<string, unknown> = { ...seed.idb };
  if (seed.pending?.length) {
    idb.pendingCreates = seed.pending.map((p) => ({
      ...p,
      sub: p.sub === undefined ? (user?.sub ?? null) : p.sub,
    }));
  }
  return { localStorage: local, idb };
}

async function launch(): Promise<Browser> {
  const executablePath = process.env.SHOTS_BROWSER;
  if (executablePath) return chromium.launch({ executablePath });
  for (const channel of ["msedge", "chrome"]) {
    try {
      return await chromium.launch({ channel });
    } catch {
      // nächster Kanal
    }
  }
  throw new Error(
    "Kein Browser gefunden: Edge oder Chrome installieren oder SHOTS_BROWSER=<pfad> setzen.",
  );
}

function listFromEnv<T extends string>(
  name: string,
  allowed: readonly T[],
): T[] | null {
  const raw = process.env[name];
  if (!raw) return null;
  const values = raw.split(",").map((v) => v.trim()) as T[];
  const unknown = values.filter((v) => !allowed.includes(v));
  if (unknown.length)
    throw new Error(`${name}: unbekannt ${unknown.join(", ")}`);
  return values;
}

/** Seitenbild für Datei-Uploads: Papier, Überschrift, ein paar Textzeilen. */
async function pageImage(page: Page, heading: string): Promise<Buffer> {
  const dataUrl = await page.evaluate((text) => {
    const canvas = document.createElement("canvas");
    canvas.width = 600;
    canvas.height = 800;
    const g = canvas.getContext("2d");
    if (!g) throw new Error("Canvas ohne 2D-Kontext");
    g.fillStyle = "#f7f2e6";
    g.fillRect(0, 0, 600, 800);
    g.fillStyle = "#3a3a3a";
    g.font = "bold 56px serif";
    g.fillText(text, 40, 100);
    g.fillStyle = "#9a948a";
    for (let y = 170; y < 760; y += 40)
      g.fillRect(40, y, 520 - (y % 7) * 30, 10);
    return canvas.toDataURL("image/png");
  }, heading);
  return Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
}

async function runStep(page: Page, step: Step): Promise<void> {
  if (typeof step === "string") {
    await page.locator(step).first().click();
  } else if ("press" in step) {
    await page.keyboard.press(step.press);
  } else if ("upload" in step) {
    const files = [];
    for (const [i, heading] of step.images.entries()) {
      files.push({
        name: `seite-${i + 1}.png`,
        mimeType: "image/png",
        buffer: await pageImage(page, heading),
      });
    }
    await page.locator(step.upload).first().setInputFiles(files);
    if (step.waitFor) await page.locator(step.waitFor).first().waitFor();
  } else if ("fill" in step) {
    await page.locator(step.fill).first().fill(step.text);
  } else if ("waitFor" in step) {
    await page.locator(step.waitFor).first().waitFor();
  } else if ("historyBack" in step) {
    await page.evaluate(() => history.back());
  } else if ("reload" in step) {
    await page.reload({ waitUntil: "load" });
  } else {
    await page.locator(step.scrollTo).first().scrollIntoViewIfNeeded();
  }
}

/** Messung je Frame im Browser (serialisiert, ohne Importe), W.88. */
function startProbe(durationMs: number): void {
  interface Sample {
    t: number;
    path: string;
    scrollY: number;
    view: string | null;
    opacity: string | null;
    transition: string;
    imgsVisible: number;
    imgsNotShown: number;
    docHeight: number;
    bottomNav: boolean;
  }
  /** Zeitpunkt (ms ab Start, `performance.now`) und Frame-Nummer (rAF). */
  interface Mark {
    t: number;
    frame: number;
    view?: string | null;
  }
  const w = window as unknown as {
    __probe: {
      start: number;
      samples: Sample[];
      images: string[];
      /** W.99: `popstate` und jeder Wechsel der Ansicht in `.app-shell` */
      nav: { popstate: Mark[]; viewChanges: Mark[] };
    };
  };
  const start = Date.now();
  const perfStart = performance.now();
  const samples: Sample[] = [];
  const nav = { popstate: [] as Mark[], viewChanges: [] as Mark[] };
  w.__probe = { start, samples, images: [], nav };
  // Frame-Nummer: zählt die rAF-Läufe. 0 Frames zwischen `popstate` und dem
  // Wechsel heißt: die neue Ansicht steht vor dem nächsten gemalten Bild.
  let frame = 0;
  const now = () => Math.round((performance.now() - perfStart) * 10) / 10;
  // Capture am Ziel läuft vor dem Listener des Routers (Bubble).
  window.addEventListener(
    "popstate",
    () => nav.popstate.push({ t: now(), frame }),
    { capture: true },
  );
  const shell = document.querySelector(".app-shell");
  if (shell) {
    new MutationObserver(() => {
      const el = shell.firstElementChild as HTMLElement | null;
      const view = el ? el.id || el.className : null;
      const last = nav.viewChanges[nav.viewChanges.length - 1];
      if (last?.view !== view) nav.viewChanges.push({ t: now(), frame, view });
    }).observe(shell, { childList: true });
  }
  const tick = () => {
    frame++;
    const view = document.querySelector(".app-shell")
      ?.firstElementChild as HTMLElement | null;
    const imgs = [...document.querySelectorAll("img")].filter((i) => {
      const r = i.getBoundingClientRect();
      return r.width > 0 && r.bottom > 0 && r.top < innerHeight;
    });
    samples.push({
      t: Date.now() - start,
      path: location.pathname,
      scrollY: Math.round(scrollY),
      view: view ? view.id || view.className : null,
      opacity: view ? getComputedStyle(view).opacity : null,
      transition: view
        ? [...view.classList].filter((c) => c.startsWith("page-")).join(" ")
        : "",
      imgsVisible: imgs.length,
      // nicht geladen bzw. (Karte) noch nicht eingeblendet
      imgsNotShown: imgs.filter(
        (i) =>
          !i.complete ||
          (i.closest(".recipe_card_container") &&
            !i.classList.contains("loaded")),
      ).length,
      docHeight: document.documentElement.scrollHeight,
      bottomNav: !!document.querySelector(".bottom-nav"),
    });
    if (Date.now() - start < durationMs) requestAnimationFrame(tick);
    else
      w.__probe.images = performance
        .getEntriesByType("resource")
        .filter((e) => e.startTime >= perfStart && e.name.includes("/images/"))
        .map((e) => `${Math.round(e.startTime - perfStart)}ms ${e.name}`);
  };
  requestAnimationFrame(tick);
}

/**
 * Bildfolge (W.88): Screencast über CDP (jedes gemalte Bild mit Zeitstempel)
 * und Messung je Frame, während `steps` laufen. Bilder als
 * `<prefix>-f<nn>-<ms>ms.jpg`, Messung als `<prefix>-frames.json`.
 */
async function recordFrames(
  page: Page,
  steps: Step[],
  prefix: string,
): Promise<string[]> {
  const DURATION_MS = 1500;
  const cdp = await page.context().newCDPSession(page);
  const frames: { at: number; data: string }[] = [];
  cdp.on("Page.screencastFrame", (f) => {
    frames.push({ at: (f.metadata.timestamp ?? 0) * 1000, data: f.data });
    void cdp
      .send("Page.screencastFrameAck", { sessionId: f.sessionId })
      .catch(() => undefined);
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 80 });
  // Erst das stehende Bild abwarten, dann messen und die Schritte ausführen
  await page.waitForTimeout(300);
  const start: number = await page.evaluate(() => Date.now());
  await page.evaluate(startProbe, DURATION_MS);
  for (const step of steps) await runStep(page, step);
  await page.waitForTimeout(DURATION_MS + 200);
  await cdp.send("Page.stopScreencast");
  const probe = await page.evaluate(
    () => (window as unknown as { __probe: unknown }).__probe,
  );
  await cdp.detach();

  const written: string[] = [];
  // Letztes Bild vor dem Start als Ausgangsbild, dann alle danach
  const firstAfter = frames.findIndex((f) => f.at >= start);
  const from = firstAfter > 0 ? firstAfter - 1 : 0;
  frames.slice(from).forEach((f, i) => {
    const ms = Math.round(f.at - start);
    const file = `${prefix}-f${String(i).padStart(2, "0")}-${ms}ms.jpg`;
    writeFileSync(file, Buffer.from(f.data, "base64"));
    written.push(file);
  });
  const json = `${prefix}-frames.json`;
  writeFileSync(json, JSON.stringify(probe, null, 1));
  written.push(json);
  return written;
}

async function shoot(
  browser: Browser,
  scenario: Scenario,
  outDir: string,
): Promise<string[]> {
  const devices = listFromEnv(
    "SHOTS_DEVICES",
    Object.keys(DEVICES) as DeviceName[],
  ) ??
    scenario.devices ?? ["iphone"];
  const themes = listFromEnv<Theme>("SHOTS_THEMES", ["hell", "dunkel"]) ??
    scenario.themes ?? ["hell", "dunkel"];
  const { server, origin } = await startServer(scenario);
  const written: string[] = [];
  try {
    for (const device of devices) {
      for (const theme of themes) {
        const context = await browser.newContext({
          ...DEVICES[device],
          colorScheme: theme === "dunkel" ? "dark" : "light",
          locale: "de-DE",
          serviceWorkers: "block",
        });
        try {
          const page = await context.newPage();
          await page.goto(`${origin}/__shots/seed`);
          await page.evaluate(applySeed, browserSeed(scenario.seed, origin));
          await page.goto(`${origin}${scenario.route}`);
          if (scenario.waitForText) {
            await page
              .getByText(scenario.waitForText)
              .first()
              .waitFor({ timeout: 15_000 });
          }
          if (!scenario.skipNetworkIdle) {
            await page.waitForLoadState("networkidle");
          }
          for (const step of scenario.clicks ?? []) await runStep(page, step);
          if (scenario.frames) {
            const prefix = join(outDir, `${device}-${theme}-${scenario.name}`);
            written.push(
              ...(await recordFrames(page, scenario.frames, prefix)),
            );
          }
          // Übergänge abklingen lassen
          await page.waitForTimeout(500);
          const file = join(outDir, `${device}-${theme}-${scenario.name}.png`);
          await page.screenshot({
            path: file,
            fullPage: scenario.fullPage ?? false,
          });
          written.push(file);
        } finally {
          await context.close();
        }
      }
    }
  } finally {
    server.close();
  }
  return written;
}

async function main(): Promise<void> {
  const [which, outArg] = process.argv.slice(2);
  if (!which || which === "--list") {
    log("Szenarien:");
    for (const s of scenarios) log(`  ${s.name}: ${s.description}`);
    log("Aufruf: npm run shots -- <szenario|all> [ausgabeordner]");
    return;
  }
  const selected =
    which === "all" ? scenarios : scenarios.filter((s) => s.name === which);
  if (!selected.length)
    throw new Error(`Unbekanntes Szenario: ${which} (--list zeigt alle)`);
  if (!existsSync(join(DIST, "index.html"))) {
    throw new Error(
      "dist/ fehlt: zuerst `npm run build` (aus einem Pfad mit großem C:).",
    );
  }
  const outDir = resolve(REPO, outArg ?? "docs/plans/shots");
  mkdirSync(outDir, { recursive: true });

  const browser = await launch();
  try {
    for (const scenario of selected) {
      for (const file of await shoot(browser, scenario, outDir)) log(file);
    }
  } finally {
    await browser.close();
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
