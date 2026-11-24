import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/auth/session", () => ({
  getAccessToken: vi.fn(async () => "token"),
  renewAfterUnauthorized: vi.fn(),
}));

import { renewAfterUnauthorized } from "@/auth/session";
import {
  api,
  ApiError,
  ApiTimeoutError,
  ConflictError,
  postFormWithProgress,
  readDownload,
  serverDetail,
} from "./client";

/** XMLHttpRequest-Attrappe: Antworten je Aufruf aus `replies`. */
class FakeXhr {
  static replies: (
    | { status: number; text: string; progress?: [number, number][] }
    | "error"
    | "timeout"
  )[] = [];
  static instances: FakeXhr[] = [];
  headers: Record<string, string> = {};
  url = "";
  timeout = 0;
  status = 0;
  responseText = "";
  upload: {
    onprogress:
      | ((e: {
          loaded: number;
          total: number;
          lengthComputable: boolean;
        }) => void)
      | null;
  } = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  ontimeout: (() => void) | null = null;
  constructor() {
    FakeXhr.instances.push(this);
  }
  open(_method: string, url: string) {
    this.url = url;
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }
  send() {
    const reply = FakeXhr.replies.shift()!;
    queueMicrotask(() => {
      if (reply === "error") return this.onerror?.();
      if (reply === "timeout") return this.ontimeout?.();
      for (const [loaded, total] of reply.progress ?? []) {
        this.upload.onprogress?.({
          loaded,
          total,
          lengthComputable: total > 0,
        });
      }
      this.status = reply.status;
      this.responseText = reply.text;
      this.onload?.();
    });
  }
}

describe("postFormWithProgress", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    FakeXhr.replies = [];
    FakeXhr.instances = [];
  });

  const post = (onProgress?: (l: number, t: number) => void) =>
    postFormWithProgress<{ ok: boolean }>("/admin/import", new FormData(), {
      timeoutMs: 1000,
      onProgress,
    });

  it("meldet den Fortschritt und liefert JSON, mit Auth-Header", async () => {
    vi.stubGlobal("XMLHttpRequest", FakeXhr);
    FakeXhr.replies = [
      {
        status: 200,
        text: '{"ok":true}',
        progress: [
          [50, 100],
          [100, 100],
        ],
      },
    ];
    const progress = vi.fn();
    expect(await post(progress)).toEqual({ ok: true });
    expect(progress.mock.calls).toEqual([
      [50, 100],
      [100, 100],
    ]);
    expect(FakeXhr.instances[0]!.url).toBe("/api/v1/admin/import");
    expect(FakeXhr.instances[0]!.headers.Authorization).toBe("Bearer token");
    expect(FakeXhr.instances[0]!.timeout).toBe(1000);
  });

  it("wirft ApiError mit dem Body bei 4xx", async () => {
    vi.stubGlobal("XMLHttpRequest", FakeXhr);
    FakeXhr.replies = [{ status: 422, text: '{"detail":"falsch"}' }];
    await expect(post()).rejects.toEqual(
      new ApiError(422, '{"detail":"falsch"}'),
    );
  });

  it("erneuert bei 401 einmal den Token und wiederholt", async () => {
    vi.stubGlobal("XMLHttpRequest", FakeXhr);
    vi.mocked(renewAfterUnauthorized).mockResolvedValueOnce("neu");
    FakeXhr.replies = [
      { status: 401, text: "" },
      { status: 200, text: '{"ok":true}' },
    ];
    expect(await post()).toEqual({ ok: true });
    expect(FakeXhr.instances).toHaveLength(2);
  });

  it("Netzfehler → TypeError, Timeout → ApiTimeoutError", async () => {
    vi.stubGlobal("XMLHttpRequest", FakeXhr);
    FakeXhr.replies = ["error", "timeout"];
    await expect(post()).rejects.toBeInstanceOf(TypeError);
    await expect(post()).rejects.toBeInstanceOf(ApiTimeoutError);
  });
});

describe("readDownload", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("liest Blob und Dateinamen aus Content-Disposition", async () => {
    const response = new Response("zip", {
      headers: {
        "Content-Disposition":
          'attachment; filename="my-cookbook-export-2026-11-18.zip"',
      },
    });
    const file = await readDownload(response);
    expect(file.filename).toBe("my-cookbook-export-2026-11-18.zip");
    expect(await file.blob.text()).toBe("zip");
  });

  it("ohne Header kein Dateiname", async () => {
    expect((await readDownload(new Response("x"))).filename).toBeNull();
  });

  it("api.get nutzt parse statt JSON und sendet den Auth-Header", async () => {
    const fetch = vi.fn(
      async () =>
        new Response("zip", {
          headers: { "Content-Disposition": "attachment; filename=a.zip" },
        }),
    );
    vi.stubGlobal("fetch", fetch);

    const file = await api.get<{ filename: string | null }>("/admin/export", {
      parse: readDownload,
    });

    expect(file.filename).toBe("a.zip");
    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(new Headers(init.headers).get("Authorization")).toBe("Bearer token");
  });
});

describe("Fehler-detail (12.4)", () => {
  afterEach(() => vi.unstubAllGlobals());

  function reply(status: number, body: string, type?: string) {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(body, {
            status,
            headers: type ? { "Content-Type": type } : {},
          }),
      ),
    );
  }
  const caught = (p: Promise<unknown>) =>
    p.then(
      () => {
        throw new Error("kein Fehler");
      },
      (e: unknown) => e,
    );

  it("409 mit code conflict → ConflictError mit current samt Revision", async () => {
    const current = { id: "r1", recipe_name: "X", revision: "rev-2" };
    reply(
      409,
      JSON.stringify({ detail: { code: "conflict", current } }),
      "application/json",
    );

    const e = await caught(api.put("/recipes/r1", { tags: [] }));

    expect(e).toBeInstanceOf(ConflictError);
    expect(e).toBeInstanceOf(ApiError);
    expect((e as ConflictError).status).toBe(409);
    expect((e as ConflictError).current).toEqual(current);
    expect((e as ConflictError).detail).toEqual({
      detail: { code: "conflict", current },
    });
  });

  it("anderes 409 (Klartext-detail) bleibt ApiError", async () => {
    reply(409, JSON.stringify({ detail: "ID vergeben" }), "application/json");
    const e = await caught(api.post("/recipes", {}));
    expect(e).toBeInstanceOf(ApiError);
    expect(e).not.toBeInstanceOf(ConflictError);
    expect(serverDetail((e as ApiError).detail)).toBe("ID vergeben");
  });

  it("JSON geparst, sonst Text wie bisher", async () => {
    reply(422, JSON.stringify({ detail: "leer" }), "application/json");
    expect(((await caught(api.get("/x"))) as ApiError).detail).toEqual({
      detail: "leer",
    });

    reply(502, "<html>Bad Gateway</html>", "text/html");
    expect(((await caught(api.get("/x"))) as ApiError).detail).toBe(
      "<html>Bad Gateway</html>",
    );

    // Kaputtes JSON trotz Typ: Text
    reply(500, "{kaputt", "application/json");
    expect(((await caught(api.get("/x"))) as ApiError).detail).toBe("{kaputt");
  });

  it("serverDetail liest geparst und Rohtext, sonst undefined", () => {
    expect(serverDetail({ detail: "a" })).toBe("a");
    expect(serverDetail('{"detail":"b"}')).toBe("b");
    expect(serverDetail("kein json")).toBeUndefined();
    expect(serverDetail({ anders: 1 })).toBeUndefined();
  });
});
