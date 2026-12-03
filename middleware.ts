/**
 * Vercel Routing Middleware (file convention: `middleware.ts` next to `package.json`).
 *
 * 1. Ships one access entry per page/document request to DataWolfi (`POST {DATAWOLFI_URL}/ingest/access`).
 * 2. Handles `POST /_telemetry/client-error` and forwards browser error reports to DataWolfi
 *    (`POST {DATAWOLFI_URL}/ingest/logs`), so the log key never reaches the browser.
 *
 * Every other request passes through unchanged. All network work runs in `context.waitUntil()` after the response
 * has been handed back to Vercel, has a 2 s timeout and swallows every error. Without keys the middleware is a no-op.
 *
 * The file has no runtime dependencies on purpose: the production deployment runs `vercel build` without
 * installing node_modules, so `@vercel/functions` would not be resolvable. `context.waitUntil()` is the documented
 * equivalent for non-Next.js projects, and returning nothing continues the request like `next()`.
 * See https://vercel.com/docs/routing-middleware/js-reference
 */

export const config = {
  runtime: 'nodejs',
  // Keep in sync with isPageRequest(). Static assets (/assets/, js, css, images, fonts, maps, search index) never match.
  matcher: [
    // directories and extensionless pages, e.g. /, /docs/guides/, /docs/v6.5/guides/foo
    '/((?!assets/|_telemetry/)(?:.*/)?[^./]*)',
    // rendered pages and raw markdown, e.g. /docs/guides/index.html, /docs/guides/index.md
    '/((?!assets/|_telemetry/).*\\.(?:html|md))',
    // files for crawlers and AI agents
    '/((?:.*/)?llms(?:-full)?\\.txt)',
    '/robots.txt',
    '/sitemap.xml',
    // same-origin browser error reports
    '/_telemetry/client-error',
  ],
};

export type Env = Record<string, string | undefined>;

export interface RequestContext {
  waitUntil(promise: Promise<unknown>): void;
}

export interface AccessEntry {
  timestamp: string;
  host: string;
  virtualHost: string;
  clientIp: string;
  method: string;
  path: string;
  query: string;
  status: number;
  bytes: number;
  durationMicroseconds: number;
  referer: string;
  userAgent: string;
  attributes: Record<string, string>;
}

export interface ClientErrorReport {
  message: string;
  source: string;
  line: number;
  column: number;
  path: string;
}

export interface LogEntry {
  timestamp: string;
  level: 'error';
  category: 'client';
  host: 'browser';
  message: string;
  attributes: Record<string, string>;
}

export const CLIENT_ERROR_PATH = '/_telemetry/client-error';
export const DEFAULT_URL = 'https://telemetry.shopware.build';
export const DEFAULT_ACCESS_SOURCE = 'shopware-devdocs-edge';
export const DEFAULT_LOG_SOURCE = 'shopware-devdocs';
export const SEND_TIMEOUT_MS = 2000;
export const MAX_REPORT_BYTES = 4096;
export const RATE_LIMIT_PER_MINUTE = 20;

const MAX_MESSAGE_LENGTH = 500;
const MAX_FIELD_LENGTH = 300;
const MAX_HEADER_LENGTH = 1024;
const MAX_RATE_LIMIT_KEYS = 5000;

export interface DataWolfiConfig {
  url: string;
  accessKey?: string;
  accessSource: string;
  logKey?: string;
  logSource: string;
}

export function readConfig(env: Env): DataWolfiConfig {
  return {
    url: (env.DATAWOLFI_URL || DEFAULT_URL).replace(/\/+$/, ''),
    accessKey: env.DATAWOLFI_INGEST_KEY || undefined,
    accessSource: env.DATAWOLFI_SOURCE || DEFAULT_ACCESS_SOURCE,
    logKey: env.DATAWOLFI_LOG_KEY || undefined,
    logSource: env.DATAWOLFI_LOG_SOURCE || DEFAULT_LOG_SOURCE,
  };
}

/**
 * Page/document requests that count for reach: extensionless paths and directories, .html, .md,
 * llms.txt, llms-full.txt, robots.txt and sitemap.xml. Mirrors config.matcher.
 */
export function isPageRequest(pathname: string): boolean {
  if (!pathname.startsWith('/') || pathname.startsWith('/assets/') || pathname.startsWith('/_telemetry/')) {
    return false;
  }

  const lastSegment = pathname.slice(pathname.lastIndexOf('/') + 1);
  if (!lastSegment.includes('.')) {
    return true;
  }

  return /\.(?:html|md)$/.test(lastSegment)
    || lastSegment === 'llms.txt'
    || lastSegment === 'llms-full.txt'
    || pathname === '/robots.txt'
    || pathname === '/sitemap.xml';
}

/** Full client IP: first entry of x-forwarded-for, then x-real-ip. Vercel overwrites both, so they cannot be spoofed. */
export function clientIp(headers: Headers): string {
  const forwarded = headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0].trim();
    if (first) {
      return first;
    }
  }

  return headers.get('x-real-ip')?.trim() || '';
}

/** Vercel region that ran the middleware, e.g. `fra1` from `fra1::fra1::abcde-123`. */
export function vercelRegion(headers: Headers, env: Env = {}): string {
  const id = headers.get('x-vercel-id');
  if (id) {
    const parts = id.split('::').filter(Boolean);
    // the last region entry is where the code ran, the trailing part is the request id
    if (parts.length > 1) {
      return parts[parts.length - 2];
    }
  }

  return env.VERCEL_REGION || 'vercel';
}

function header(headers: Headers, name: string): string {
  return (headers.get(name) || '').slice(0, MAX_HEADER_LENGTH);
}

export function buildAccessEntry(request: Request, env: Env = {}, now: Date = new Date()): AccessEntry {
  const url = new URL(request.url);
  const headers = request.headers;

  const attributes: Record<string, string> = {};
  const signatureAgent = header(headers, 'signature-agent');
  if (signatureAgent) {
    attributes.signature_agent = signatureAgent;
  }
  if (header(headers, 'accept').trim().toLowerCase().startsWith('text/markdown')) {
    attributes.accept_markdown = '1';
  }

  return {
    timestamp: now.toISOString(),
    host: vercelRegion(headers, env),
    virtualHost: header(headers, 'x-forwarded-host') || header(headers, 'host') || url.host,
    clientIp: clientIp(headers),
    method: request.method,
    path: url.pathname,
    // query strings can carry tokens, never send them
    query: '',
    // the middleware runs before the static response exists, the status is not known here
    status: 200,
    bytes: 0,
    durationMicroseconds: 0,
    referer: header(headers, 'referer'),
    userAgent: header(headers, 'user-agent'),
    attributes,
  };
}

function cleanString(value: unknown, maxLength: number): string {
  return typeof value === 'string' ? value.replace(/\s*[\u0000-\u001f\u007f]+\s*/g, ' ').trim().slice(0, maxLength) : '';
}

function cleanNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
}

/** Drops query string and fragment, they can carry tokens. */
export function stripQuery(value: string): string {
  return value.split(/[?#]/, 1)[0];
}

/** Validates and caps a browser error report. Returns null for anything that is not a usable report. */
export function parseClientErrorReport(body: string): ClientErrorReport | null {
  if (!body || body.length > MAX_REPORT_BYTES) {
    return null;
  }

  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    return null;
  }

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return null;
  }

  const raw = data as Record<string, unknown>;
  const message = cleanString(raw.message, MAX_MESSAGE_LENGTH);
  if (!message) {
    return null;
  }

  const path = stripQuery(cleanString(raw.path, MAX_FIELD_LENGTH));

  return {
    message,
    source: stripQuery(cleanString(raw.source, MAX_FIELD_LENGTH)),
    line: cleanNumber(raw.line),
    column: cleanNumber(raw.column),
    path: path.startsWith('/') ? path : '',
  };
}

export function userAgentFamily(userAgent: string): string {
  if (/Edg(?:e|A|iOS)?\//.test(userAgent)) return 'edge';
  if (/OPR\/|Opera/.test(userAgent)) return 'opera';
  if (/Firefox\/|FxiOS\//.test(userAgent)) return 'firefox';
  if (/Chrome\/|CriOS\//.test(userAgent)) return 'chrome';
  if (/Safari\//.test(userAgent)) return 'safari';
  return 'other';
}

export function buildLogEntry(report: ClientErrorReport, userAgent: string, now: Date = new Date()): LogEntry {
  return {
    timestamp: now.toISOString(),
    level: 'error',
    category: 'client',
    host: 'browser',
    message: report.message,
    attributes: {
      path: report.path,
      source: report.source,
      line: String(report.line),
      column: String(report.column),
      userAgentFamily: userAgentFamily(userAgent),
    },
  };
}

/** Same-origin check: the Origin header (sent by browsers on every POST) must match the requested origin. */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) {
    return request.headers.get('sec-fetch-site') === 'same-origin';
  }

  const url = new URL(request.url);
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || url.host;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** Simple fixed-window limiter per client IP and instance. Good enough to stop one browser from flooding the endpoint. */
export class RateLimiter {
  private windows = new Map<string, { start: number; count: number }>();

  constructor(private readonly limit: number, private readonly windowMs = 60_000, private readonly maxKeys = MAX_RATE_LIMIT_KEYS) {}

  allow(key: string, now: number = Date.now()): boolean {
    const current = this.windows.get(key);
    if (!current || now - current.start >= this.windowMs) {
      if (!current && this.windows.size >= this.maxKeys) {
        this.windows.clear();
      }
      this.windows.set(key, { start: now, count: 1 });
      return true;
    }

    current.count++;
    return current.count <= this.limit;
  }
}

type Fetch = typeof fetch;

/** Posts JSON to DataWolfi with a timeout. Never throws. */
export async function send(url: string, key: string, body: unknown, fetchImpl: Fetch = fetch): Promise<void> {
  try {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${key}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    if (!response.ok) {
      console.warn(`DataWolfi ingest returned ${response.status}`);
    }
  } catch {
    // telemetry must never affect the site
  }
}

/** Returns the promise that ships the access entry, or null when access telemetry is disabled or not applicable. */
export function trackAccess(request: Request, env: Env, fetchImpl: Fetch = fetch): Promise<void> | null {
  const settings = readConfig(env);
  if (!settings.accessKey || !isPageRequest(new URL(request.url).pathname)) {
    return null;
  }

  return send(`${settings.url}/ingest/access`, settings.accessKey, {
    source: settings.accessSource,
    entries: [buildAccessEntry(request, env)],
  }, fetchImpl);
}

const limiter = new RateLimiter(RATE_LIMIT_PER_MINUTE);

function empty(status: number): Response {
  return new Response(null, { status, headers: { 'cache-control': 'no-store' } });
}

/** Handles POST /_telemetry/client-error. Always answers quickly, forwarding runs in the background. */
export async function handleClientError(
  request: Request,
  env: Env,
  waitUntil: (promise: Promise<unknown>) => void,
  rateLimiter: RateLimiter = limiter,
  fetchImpl: Fetch = fetch,
): Promise<Response> {
  if (request.method !== 'POST') {
    return new Response(null, { status: 405, headers: { allow: 'POST', 'cache-control': 'no-store' } });
  }
  if (!isSameOrigin(request)) {
    return empty(403);
  }

  const length = Number(request.headers.get('content-length') || '0');
  if (length > MAX_REPORT_BYTES) {
    return empty(413);
  }

  const settings = readConfig(env);
  if (!settings.logKey) {
    return empty(204);
  }
  if (!rateLimiter.allow(clientIp(request.headers) || 'unknown')) {
    return empty(429);
  }

  let body: string;
  try {
    body = await request.text();
  } catch {
    return empty(400);
  }

  const report = parseClientErrorReport(body);
  if (!report) {
    return empty(body.length > MAX_REPORT_BYTES ? 413 : 400);
  }

  waitUntil(send(`${settings.url}/ingest/logs`, settings.logKey, {
    source: settings.logSource,
    entries: [buildLogEntry(report, request.headers.get('user-agent') || '')],
  }, fetchImpl));

  return empty(204);
}

function background(context: RequestContext | undefined): (promise: Promise<unknown>) => void {
  return (promise) => {
    if (context && typeof context.waitUntil === 'function') {
      context.waitUntil(promise);
    }
    // without a context the promise still runs, it just may be cut short
  };
}

export default async function middleware(request: Request, context?: RequestContext): Promise<Response | undefined> {
  try {
    const env = process.env as Env;

    if (new URL(request.url).pathname === CLIENT_ERROR_PATH) {
      return await handleClientError(request, env, background(context));
    }

    const pending = trackAccess(request, env);
    if (pending) {
      background(context)(pending);
    }
  } catch {
    // telemetry must never affect the site
  }

  // returning nothing continues to the static file, like next() from @vercel/functions
  return undefined;
}
