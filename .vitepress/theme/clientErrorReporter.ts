/**
 * Reports uncaught browser errors to the same-origin endpoint handled by `middleware.ts`, which forwards them to
 * DataWolfi. No key is involved on the client side. Reports are sampled per page load and capped.
 */

export const REPORT_ENDPOINT = '/_telemetry/client-error';
export const SAMPLE_RATE = 0.5;
export const MAX_REPORTS_PER_PAGE_LOAD = 5;

export interface ClientErrorPayload {
  message: string;
  source: string;
  line: number;
  column: number;
  path: string;
}

const IGNORED_MESSAGES = [
  /^Script error\.?$/i, // cross-origin script without details
  /ResizeObserver loop/i, // benign browser notice
];

const IGNORED_SOURCES = /^(?:chrome|moz|safari(?:-web)?|ms-browser)-extension:/i;

function stripQuery(value: string): string {
  return value.split(/[?#]/, 1)[0];
}

export function buildPayload(input: { message?: unknown; source?: unknown; line?: unknown; column?: unknown; path: string }): ClientErrorPayload | null {
  const message = typeof input.message === 'string' ? input.message.slice(0, 500) : '';
  const source = typeof input.source === 'string' ? stripQuery(input.source).slice(0, 300) : '';

  if (!message || IGNORED_MESSAGES.some((pattern) => pattern.test(message)) || IGNORED_SOURCES.test(source)) {
    return null;
  }

  return {
    message,
    source,
    line: typeof input.line === 'number' ? input.line : 0,
    column: typeof input.column === 'number' ? input.column : 0,
    path: stripQuery(input.path).slice(0, 300),
  };
}

function reasonMessage(reason: unknown): string {
  if (reason instanceof Error) {
    return `Unhandled rejection: ${reason.name}: ${reason.message}`;
  }
  if (typeof reason === 'string') {
    return `Unhandled rejection: ${reason}`;
  }
  return 'Unhandled rejection';
}

export interface ReporterOptions {
  sampleRate?: number;
  maxReports?: number;
  random?: () => number;
  send?: (payload: ClientErrorPayload) => void;
}

export function createReporter(options: ReporterOptions = {}) {
  const sampled = (options.random ?? Math.random)() < (options.sampleRate ?? SAMPLE_RATE);
  const maxReports = options.maxReports ?? MAX_REPORTS_PER_PAGE_LOAD;
  const send = options.send ?? sendReport;
  const seen = new Set<string>();
  let sent = 0;

  return (payload: ClientErrorPayload | null): boolean => {
    if (!sampled || !payload || sent >= maxReports) {
      return false;
    }

    const key = `${payload.message}|${payload.source}|${payload.line}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    sent++;

    try {
      send(payload);
    } catch {
      // reporting must never cause new errors
    }
    return true;
  };
}

function sendReport(payload: ClientErrorPayload): void {
  void fetch(REPORT_ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    credentials: 'omit',
    keepalive: true,
  }).catch(() => undefined);
}

let installed = false;

export function isLocalHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname.endsWith('.localhost');
}

/** Hooks window error and unhandledrejection. Only active in the browser on deployed hosts, never during SSR or locally. */
export function installClientErrorReporter(): void {
  if (installed || typeof window === 'undefined' || isLocalHost(window.location.hostname)) {
    return;
  }
  installed = true;

  const report = createReporter();

  window.addEventListener('error', (event: ErrorEvent) => {
    report(buildPayload({
      message: event.message || (event.error instanceof Error ? event.error.message : ''),
      source: event.filename,
      line: event.lineno,
      column: event.colno,
      path: window.location.pathname,
    }));
  });

  window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
    report(buildPayload({
      message: reasonMessage(event.reason),
      source: '',
      path: window.location.pathname,
    }));
  });
}
