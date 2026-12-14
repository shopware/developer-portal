import {describe, expect, it, vi} from "vitest";
import middleware, {
  buildAccessEntry,
  buildLogEntry,
  clientIp,
  config,
  handleClientError,
  isPageRequest,
  isSameOrigin,
  MAX_REPORT_BYTES,
  parseClientErrorReport,
  RateLimiter,
  readConfig,
  REJECTED_PAUSE_MS,
  FAILURE_PAUSE_MS,
  FAILURES_BEFORE_PAUSE,
  send,
  SendBreaker,
  stripQuery,
  trackAccess,
  userAgentFamily,
  vercelRegion,
} from "../../middleware";

const CHROME = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const KEY = "test-key";

function okFetch() {
  return vi.fn(async () => new Response("{}", {status: 200}));
}

function pageRequest(path: string, headers: Record<string, string> = {}) {
  return new Request(`https://developer.shopware.com${path}`, {
    headers: {
      host: "developer.shopware.com",
      "x-forwarded-for": "203.0.113.7, 10.0.0.1",
      "x-vercel-id": "fra1::fra1::abcde-1700000000000-123456",
      "user-agent": CHROME,
      ...headers,
    },
  });
}

function reportRequest(body: string, headers: Record<string, string> = {}) {
  return new Request("https://developer.shopware.com/_telemetry/client-error", {
    method: "POST",
    body,
    headers: {
      host: "developer.shopware.com",
      origin: "https://developer.shopware.com",
      "content-type": "application/json",
      "x-forwarded-for": "203.0.113.7",
      "user-agent": CHROME,
      ...headers,
    },
  });
}

describe("isPageRequest", () => {
  it.each([
    "/",
    "/docs/",
    "/docs/guides/plugins",
    "/docs/v6.5/guides/installation",
    "/docs/guides/index.html",
    "/docs/guides/index.md",
    "/llms.txt",
    "/llms-full.txt",
    "/docs/llms.txt",
    "/robots.txt",
    "/sitemap.xml",
  ])("accepts %s", (path) => {
    expect(isPageRequest(path)).toBe(true);
  });

  it.each([
    "/assets/app.B1x2.js",
    "/assets/index.html",
    "/assets/chunks/page",
    "/favicon.webp",
    "/logo.svg",
    "/img/foo.png",
    "/fonts/inter.woff2",
    "/app.js",
    "/style.css",
    "/app.js.map",
    "/hashmap.json",
    "/search-index.json",
    "/docs/sitemap.xml.gz",
    "/_telemetry/client-error",
    "relative",
  ])("rejects %s", (path) => {
    expect(isPageRequest(path)).toBe(false);
  });

  it("has a matcher entry for every page kind and the error endpoint", () => {
    expect(config.matcher).toContain("/robots.txt");
    expect(config.matcher).toContain("/sitemap.xml");
    expect(config.matcher).toContain("/_telemetry/client-error");
    expect(config.matcher.some((pattern) => pattern.includes("llms"))).toBe(true);
    expect(config.matcher.some((pattern) => pattern.includes("html|md"))).toBe(true);
  });
});

describe("clientIp", () => {
  it("takes the first x-forwarded-for entry", () => {
    expect(clientIp(new Headers({"x-forwarded-for": "203.0.113.7, 10.0.0.1"}))).toBe("203.0.113.7");
  });

  it("keeps full IPv6 addresses", () => {
    expect(clientIp(new Headers({"x-forwarded-for": "2001:db8::1"}))).toBe("2001:db8::1");
  });

  it("falls back to x-real-ip", () => {
    expect(clientIp(new Headers({"x-real-ip": " 198.51.100.4 "}))).toBe("198.51.100.4");
  });

  it("returns an empty string without headers", () => {
    expect(clientIp(new Headers())).toBe("");
  });
});

describe("vercelRegion", () => {
  it("reads the executing region from x-vercel-id", () => {
    expect(vercelRegion(new Headers({"x-vercel-id": "fra1::iad1::abcde-123"}))).toBe("iad1");
  });

  it("falls back to VERCEL_REGION", () => {
    expect(vercelRegion(new Headers(), {VERCEL_REGION: "cdg1"})).toBe("cdg1");
  });
});

describe("readConfig", () => {
  it("uses defaults", () => {
    expect(readConfig({})).toEqual({
      url: "https://telemetry.shopware.build",
      accessKey: undefined,
      accessSource: "shopware-devdocs-edge",
      logKey: undefined,
      logSource: "shopware-devdocs",
    });
  });

  it("trims a trailing slash from the url", () => {
    expect(readConfig({DATAWOLFI_URL: "http://localhost:5000/"}).url).toBe("http://localhost:5000");
  });
});

describe("buildAccessEntry", () => {
  it("builds the contract payload", () => {
    const now = new Date("2026-12-03T10:00:00.123Z");
    const entry = buildAccessEntry(pageRequest("/docs/guides/?token=secret#top", {
      referer: "https://www.google.com/",
      accept: "text/markdown, text/html;q=0.9",
      "signature-agent": "\"https://chatgpt.com\"",
    }), {}, now);

    expect(entry).toEqual({
      timestamp: "2026-12-03T10:00:00.123Z",
      host: "fra1",
      virtualHost: "developer.shopware.com",
      clientIp: "203.0.113.7",
      method: "GET",
      path: "/docs/guides/",
      query: "",
      status: 200,
      bytes: 0,
      durationMicroseconds: 0,
      referer: "https://www.google.com/",
      userAgent: CHROME,
      attributes: {
        signature_agent: "\"https://chatgpt.com\"",
        accept_markdown: "1",
      },
    });
  });

  it("leaves optional attributes out", () => {
    const entry = buildAccessEntry(pageRequest("/", {accept: "text/html"}));
    expect(entry.attributes).toEqual({});
  });
});

describe("trackAccess", () => {
  it("is a no-op without key", () => {
    const fetchImpl = okFetch();
    expect(trackAccess(pageRequest("/docs/"), {}, fetchImpl)).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("skips assets", () => {
    const fetchImpl = okFetch();
    expect(trackAccess(pageRequest("/assets/app.js"), {DATAWOLFI_INGEST_KEY: KEY}, fetchImpl)).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("posts one entry with the bearer key", async () => {
    const fetchImpl = okFetch();
    await trackAccess(pageRequest("/docs/"), {DATAWOLFI_INGEST_KEY: KEY, DATAWOLFI_URL: "https://dw.test/"}, fetchImpl);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://dw.test/ingest/access");
    expect((init.headers as Record<string, string>).authorization).toBe(`Bearer ${KEY}`);
    const body = JSON.parse(init.body as string);
    expect(body.source).toBe("shopware-devdocs-edge");
    expect(body.entries).toHaveLength(1);
    expect(body.entries[0].path).toBe("/docs/");
  });

  it("swallows network errors", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("down");
    });
    await expect(trackAccess(pageRequest("/docs/"), {DATAWOLFI_INGEST_KEY: KEY}, fetchImpl)).resolves.toBeUndefined();
  });
});

describe("parseClientErrorReport", () => {
  it("accepts and cleans a report", () => {
    expect(parseClientErrorReport(JSON.stringify({
      message: "TypeError: x is undefined\n at foo",
      source: "https://developer.shopware.com/assets/app.js?v=1",
      line: 12,
      column: 3.7,
      path: "/docs/guides/?q=secret",
      extra: "dropped",
    }))).toEqual({
      message: "TypeError: x is undefined at foo",
      source: "https://developer.shopware.com/assets/app.js",
      line: 12,
      column: 3,
      path: "/docs/guides/",
    });
  });

  it("caps long fields", () => {
    const report = parseClientErrorReport(JSON.stringify({message: "a".repeat(2000), source: "b".repeat(1000), path: "/" + "c".repeat(1000)}));
    expect(report?.message).toHaveLength(500);
    expect(report?.source).toHaveLength(300);
    expect(report?.path).toHaveLength(300);
  });

  it("defaults bad numbers and relative paths", () => {
    expect(parseClientErrorReport(JSON.stringify({message: "x", line: "12", column: -1, path: "https://evil.test/"}))).toEqual({
      message: "x", source: "", line: 0, column: 0, path: "",
    });
  });

  it.each([
    "",
    "not json",
    "[]",
    "null",
    JSON.stringify({message: ""}),
    JSON.stringify({message: 42}),
    JSON.stringify({message: "x".repeat(MAX_REPORT_BYTES)}),
  ])("rejects %s", (body) => {
    expect(parseClientErrorReport(body)).toBeNull();
  });
});

describe("helpers", () => {
  it("strips query and fragment", () => {
    expect(stripQuery("/a/b?c=1#d")).toBe("/a/b");
    expect(stripQuery("/a#d?x")).toBe("/a");
  });

  it.each([
    [CHROME, "chrome"],
    ["Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0", "edge"],
    ["Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0", "firefox"],
    ["Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 Version/18.1 Safari/605.1.15", "safari"],
    ["curl/8.5.0", "other"],
  ])("userAgentFamily(%s) = %s", (ua, family) => {
    expect(userAgentFamily(ua)).toBe(family);
  });

  it("builds a log entry", () => {
    expect(buildLogEntry({message: "boom", source: "s.js", line: 1, column: 2, path: "/docs/"}, CHROME, new Date("2026-12-03T10:00:00Z"))).toEqual({
      timestamp: "2026-12-03T10:00:00.000Z",
      level: "error",
      category: "client",
      host: "browser",
      message: "boom",
      attributes: {path: "/docs/", source: "s.js", line: "1", column: "2", userAgentFamily: "chrome"},
    });
  });

  it("checks the origin", () => {
    expect(isSameOrigin(reportRequest("{}"))).toBe(true);
    expect(isSameOrigin(reportRequest("{}", {origin: "https://evil.test"}))).toBe(false);
    expect(isSameOrigin(reportRequest("{}", {origin: "null"}))).toBe(false);
  });

  it("rate limits per key and window", () => {
    const limiter = new RateLimiter(2, 1000);
    expect(limiter.allow("a", 0)).toBe(true);
    expect(limiter.allow("a", 10)).toBe(true);
    expect(limiter.allow("a", 20)).toBe(false);
    expect(limiter.allow("b", 20)).toBe(true);
    expect(limiter.allow("a", 1000)).toBe(true);
  });

  it("bounds the rate limiter memory", () => {
    const limiter = new RateLimiter(1, 1000, 2);
    limiter.allow("a", 0);
    limiter.allow("b", 0);
    limiter.allow("c", 0);
    expect(limiter.allow("a", 0)).toBe(true);
  });
});

describe("handleClientError", () => {
  const env = {DATAWOLFI_LOG_KEY: KEY};
  const body = JSON.stringify({message: "boom", source: "/assets/app.js", line: 1, column: 1, path: "/docs/"});

  it("forwards a valid report to the logs endpoint", async () => {
    const fetchImpl = okFetch();
    const pending: Promise<unknown>[] = [];
    const response = await handleClientError(reportRequest(body), env, (p) => pending.push(p), new RateLimiter(5), fetchImpl);
    await Promise.all(pending);

    expect(response.status).toBe(204);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://telemetry.shopware.build/ingest/logs");
    const sent = JSON.parse(init.body as string);
    expect(sent.source).toBe("shopware-devdocs");
    expect(sent.entries[0].message).toBe("boom");
    expect(JSON.stringify(sent)).not.toContain("203.0.113.7");
  });

  it("is a no-op without key", async () => {
    const fetchImpl = okFetch();
    const waitUntil = vi.fn();
    const response = await handleClientError(reportRequest(body), {}, waitUntil, new RateLimiter(5), fetchImpl);
    expect(response.status).toBe(204);
    expect(waitUntil).not.toHaveBeenCalled();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects cross-origin, oversized, invalid and flooding reports", async () => {
    const waitUntil = vi.fn();
    const limiter = new RateLimiter(1);
    expect((await handleClientError(reportRequest(body, {origin: "https://evil.test"}), env, waitUntil, limiter)).status).toBe(403);
    expect((await handleClientError(reportRequest(body, {"content-length": String(MAX_REPORT_BYTES + 1)}), env, waitUntil, limiter)).status).toBe(413);
    expect((await handleClientError(reportRequest("nope"), env, waitUntil, limiter)).status).toBe(400);
    expect((await handleClientError(reportRequest(body), env, waitUntil, limiter)).status).toBe(429);
    expect(waitUntil).not.toHaveBeenCalled();
  });

  it("only allows POST", async () => {
    const request = new Request("https://developer.shopware.com/_telemetry/client-error");
    expect((await handleClientError(request, env, vi.fn())).status).toBe(405);
  });
});

describe("middleware", () => {
  it("passes page requests through unchanged without keys", async () => {
    const waitUntil = vi.fn();
    await expect(middleware(pageRequest("/docs/"), {waitUntil})).resolves.toBeUndefined();
    expect(waitUntil).not.toHaveBeenCalled();
  });

  it("never throws on odd requests", async () => {
    const request = {url: "not a url", headers: new Headers(), method: "GET"} as unknown as Request;
    await expect(middleware(request)).resolves.toBeUndefined();
  });
});

describe("send breaker", () => {
  const url = "https://telemetry.example/ingest/access";

  function clock(start = 1_000_000) {
    let now = start;
    return {now: () => now, advance: (ms: number) => { now += ms; }};
  }

  it("pauses after the key is rejected and resumes later", async () => {
    const time = clock();
    const breaker = new SendBreaker(time.now);
    const rejecting = vi.fn(async () => new Response(null, {status: 403}));

    await send(url, KEY, {}, rejecting, breaker);
    await send(url, KEY, {}, rejecting, breaker);
    expect(rejecting).toHaveBeenCalledTimes(1);

    time.advance(REJECTED_PAUSE_MS);
    await send(url, KEY, {}, rejecting, breaker);
    expect(rejecting).toHaveBeenCalledTimes(2);
  });

  it("pauses after repeated network failures only", async () => {
    const time = clock();
    const breaker = new SendBreaker(time.now);
    const failing = vi.fn(async () => { throw new Error("timeout"); });

    for (let i = 0; i < FAILURES_BEFORE_PAUSE; i++) {
      await send(url, KEY, {}, failing, breaker);
    }
    expect(failing).toHaveBeenCalledTimes(FAILURES_BEFORE_PAUSE);

    await send(url, KEY, {}, failing, breaker);
    expect(failing).toHaveBeenCalledTimes(FAILURES_BEFORE_PAUSE);

    time.advance(FAILURE_PAUSE_MS);
    await send(url, KEY, {}, failing, breaker);
    expect(failing).toHaveBeenCalledTimes(FAILURES_BEFORE_PAUSE + 1);
  });

  it("resets the failure count after a success", async () => {
    const breaker = new SendBreaker(clock().now);
    const failing = vi.fn(async () => { throw new Error("timeout"); });

    for (let i = 0; i < FAILURES_BEFORE_PAUSE - 1; i++) {
      await send(url, KEY, {}, failing, breaker);
    }
    await send(url, KEY, {}, okFetch(), breaker);
    await send(url, KEY, {}, failing, breaker);

    expect(breaker.isOpen()).toBe(false);
  });
});
