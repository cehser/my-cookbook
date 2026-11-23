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
  postFormWithProgress,
  readDownload,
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
