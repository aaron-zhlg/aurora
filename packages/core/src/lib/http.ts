/** Minimal fetch abstraction so upstream calls can be swapped in tests and demos. */
export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

export const defaultFetcher: Fetcher = (url, init) => fetch(url, init);

export class UpstreamError extends Error {
  constructor(
    message: string,
    readonly url: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "UpstreamError";
  }
}

export interface FetchJsonOptions {
  /** Server-side only: browsers do not allow setting User-Agent. */
  userAgent?: string;
  timeoutMs?: number;
  headers?: Record<string, string>;
}

/**
 * Fetch and parse JSON. NOAA SWPC occasionally appends trailing NUL bytes to JSON
 * responses, so they are stripped before parsing.
 */
export async function fetchJson(fetcher: Fetcher, url: string, opts: FetchJsonOptions = {}): Promise<unknown> {
  const headers: Record<string, string> = { Accept: "application/json", ...opts.headers };
  if (opts.userAgent) headers["User-Agent"] = opts.userAgent;
  const res = await fetcher(url, { headers, signal: AbortSignal.timeout(opts.timeoutMs ?? 20_000) });
  if (!res.ok) throw new UpstreamError(`HTTP ${res.status} from ${url}`, url, res.status);
  return parseLenientJson(await res.text(), url);
}

export function parseLenientJson(text: string, url = "<inline>"): unknown {
  const cleaned = text.replace(/\u0000+/g, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch (err) {
    throw new UpstreamError(`Invalid JSON from ${url}: ${(err as Error).message}`, url);
  }
}
