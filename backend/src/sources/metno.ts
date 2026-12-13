import { parseLocationforecast, UpstreamError, type CloudForecast, type Fetcher, type WeatherProvider } from "@aurora/core";
import type { KeyValueCache } from "../storage/cache.js";

/**
 * MET Norway Locationforecast 2.0, with the caching its terms require
 * (https://docs.api.met.no/doc/TermsOfService):
 *  - identify ourselves in the User-Agent, or requests are blocked
 *  - at most 4 decimals in coordinates
 *  - honour Expires and re-validate with If-Modified-Since
 *  - cache for at least 30 min in the Nordics and 3 h elsewhere
 */

/** Round to a ~11 km cache cell. Users in the same cell share one upstream call. */
export function cacheCell(lat: number, lon: number): { lat: number; lon: number } {
  return { lat: Math.round(lat * 10) / 10, lon: Math.round(lon * 10) / 10 };
}

export function minCacheSeconds(lat: number, lon: number): number {
  const nordic = lat >= 53 && lat <= 82 && lon >= -10 && lon <= 40;
  return nordic ? 30 * 60 : 3 * 60 * 60;
}

interface CachedEntry {
  forecast: CloudForecast;
  /** Epoch ms after which we must re-validate. */
  expires: number;
  lastModified: string | null;
}

export class MetNoProvider implements WeatherProvider {
  readonly name = "met.no";

  constructor(
    private readonly fetcher: Fetcher,
    private readonly cache: KeyValueCache,
    private readonly opts: { baseUrl: string; userAgent: string; now?: () => Date },
  ) {}

  async cloudForecast(lat: number, lon: number): Promise<CloudForecast> {
    const cell = cacheCell(lat, lon);
    const key = `metno:${cell.lat}:${cell.lon}`;
    const now = (this.opts.now ?? (() => new Date()))().getTime();
    const cached = await this.cache.get<CachedEntry>(key);
    if (cached && cached.expires > now) return cached.forecast;

    const url = `${this.opts.baseUrl}/weatherapi/locationforecast/2.0/compact?lat=${cell.lat.toFixed(1)}&lon=${cell.lon.toFixed(1)}`;
    const headers: Record<string, string> = { "User-Agent": this.opts.userAgent, Accept: "application/json" };
    if (cached?.lastModified) headers["If-Modified-Since"] = cached.lastModified;

    let res: Response;
    try {
      res = await this.fetcher(url, { headers, signal: AbortSignal.timeout(10_000) });
    } catch (err) {
      if (cached) return cached.forecast;
      throw err;
    }
    const expiresHeader = Date.parse(res.headers.get("expires") ?? "");
    const expires = Math.max(now + minCacheSeconds(cell.lat, cell.lon) * 1000, Number.isNaN(expiresHeader) ? 0 : expiresHeader);

    let entry: CachedEntry;
    if (res.status === 304 && cached) {
      entry = { ...cached, expires };
    } else if (res.ok) {
      entry = {
        forecast: { provider: this.name, ...parseLocationforecast(await res.json()) },
        expires,
        lastModified: res.headers.get("last-modified"),
      };
    } else {
      if (cached) return cached.forecast; // stale beats nothing
      throw new UpstreamError(`HTTP ${res.status} from MET Norway`, url, res.status);
    }
    // Keep a day so it can be re-validated with If-Modified-Since.
    await this.cache.set(key, entry, 24 * 3600);
    return entry.forecast;
  }
}
