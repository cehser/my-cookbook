import { describe, expect, it } from "vitest";
import { assetCacheWillUpdate } from "./assetCacheGuard";

const check = (path: string, type: string, status = 200) => {
  const response = new Response("x", {
    status,
    headers: { "content-type": type },
  });
  return assetCacheWillUpdate({
    request: new Request(`https://kochbuch.example${path}`),
    response,
  }).then((r) => (r === response ? "cache" : r));
};

describe("assetCacheWillUpdate (Runtime-Cache pdf-export)", () => {
  it("cacht Chunk und Schrift mit passendem Typ", async () => {
    expect(
      await check(
        "/assets/pdfRenderer-a1.js",
        "text/javascript; charset=utf-8",
      ),
    ).toBe("cache");
    expect(
      await check("/assets/pdfRenderer-a1.js", "application/javascript"),
    ).toBe("cache");
    expect(await check("/assets/Inter-Regular-b2.ttf", "font/ttf")).toBe(
      "cache",
    );
    expect(
      await check("/assets/Inter-Bold-b2.ttf", "application/octet-stream"),
    ).toBe("cache");
  });

  it("verwirft index.html (SPA-Fallback nach Deploy) unter Chunk- und Schrift-URL", async () => {
    expect(
      await check("/assets/pdfRenderer-alt.js", "text/html; charset=utf-8"),
    ).toBeNull();
    expect(
      await check("/assets/Inter-Regular-alt.ttf", "text/html"),
    ).toBeNull();
  });

  it("verwirft Chunks ohne JavaScript-Typ und andere Status", async () => {
    expect(await check("/assets/pdfRenderer-a1.js", "")).toBeNull();
    expect(
      await check("/assets/pdfRenderer-a1.js", "text/javascript", 404),
    ).toBeNull();
  });
});
