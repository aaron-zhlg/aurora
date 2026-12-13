import { z } from "zod";
import type { Fetcher } from "../lib/http.js";
import { UpstreamError } from "../lib/http.js";
import type { KeyValueCache } from "../storage/cache.js";
import type { CloudForecast, CloudHour, WeatherProvider } from "./weather.js";

/**
 * MET Norway Locationforecast 2.0 (free, CC BY 4.0, commercial use allowed).
 *
 * Terms we must respect (https://docs.api.met.no/doc/TermsOfService):
 *  - identify ourselves in the User-Agent, or requests are blocked
 *  - at most 4 decimals in coordinates
 *  - honour Expires, and re-validate with If-Modified-Since
 *  - cache for at least 30 min in the Nordics and 3 h elsewhere
 */
const schema = z.object({
  properties: z.object({
    meta: z.object({ updated_at: z.string() }).partial().optional(),
    timeseries: z.array(
      z.object({
        time: z.string(),
        data: z.object({
          instant: z.object({
            details: z.object({ cloud_area_fraction: z.number().optional() }).loose(),
          }),
        }).loose(),
      }),
    ),
  }),
});

export function parseLocationforecast(json: unknown): { updatedAt: string; hours: CloudHour[] } {
  const data = schema.parse(json);
  const hours: CloudHour[] = [];
  for (const entry of data.properties.timeseries) {
    const cloud = entry.data.instant.details.cloud_area_fraction;
    const t = new Date(entry.time);
    if (cloud === undefined || Number.isNaN(t.getTime())) continue;
    hours.push({ time: t.toISOString(), cloudCover: Math.round(Math.max(0, Math.min(100, cloud))) });
  }
  return {
    updatedAt: data.properties.meta?.updated_at ?? new Date().toISOString(),
    hours,
  };
}

/** Round to a ~11 km cache cell. Users in the same cell share one upstream call. */
export function cacheCell(lat: number, lon: number): { lat: number; lon: number } {
  return { lat: Math.round(lat * 10) / 10, lon: Math.round(lon * 10) / 10 };
}

function isNordic(lat: number, lon: number): boolean {
  return lat >= 53 && lat <= 82 && lon >= -10 && lon <= 40;
}

/** Minimum client-side cache time required by the MET Norway terms. */
export function minCacheSeconds(lat: number, lon: number): number {
  return isNordic(lat, lon) ? 30 * 60 : 3 * 60 * 60;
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

    const url =
      `${this.opts.baseUrl}/weatherapi/locationforecast/2.0/compact` +
      `?lat=${cell.lat.toFixed(1)}&lon=${cell.lon.toFixed(1)}`;
    const headers: Record<string, string> = {
      "User-Agent": this.opts.userAgent,
      Accept: "application/json",
    };
    if (cached?.lastModified) headers["If-Modified-Since"] = cached.lastModified;

    const res = await this.fetcher(url, { headers, signal: AbortSignal.timeout(10_000) });
    const minExpiry = now + minCacheSeconds(cell.lat, cell.lon) * 1000;
    const expiresHeader = Date.parse(res.headers.get("expires") ?? "");
    const expires = Math.max(minExpiry, Number.isNaN(expiresHeader) ? 0 : expiresHeader);

    let entry: CachedEntry;
    if (res.status === 304 && cached) {
      entry = { ...cached, expires };
    } else if (res.ok) {
      const parsed = parseLocationforecast(await res.json());
      entry = {
        forecast: { provider: this.name, ...parsed },
        expires,
        lastModified: res.headers.get("last-modified"),
      };
    } else {
      if (cached) return cached.forecast; // serve stale rather than nothing
      throw new UpstreamError(`HTTP ${res.status} from MET Norway`, url, res.status);
    }

    // Keep the entry for a day so it can be re-validated with If-Modified-Since.
    await this.cache.set(key, entry, 24 * 3600);
    return entry.forecast;
  }
}
