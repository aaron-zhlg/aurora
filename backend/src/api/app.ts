import tzLookup from "@photostructure/tz-lookup";
import {
  buildForecast,
  summarize,
  type CloudForecast,
  type CloudGridV1,
  type ErrorV1,
  type ForecastV1,
  type OvationV1,
  type PlaceSummaryV1,
  type Snapshot,
  type WeatherProvider,
} from "@aurora/core";
import { log } from "../lib/log.js";

/**
 * HTTP routes, framework-free so they run unchanged in Lambda and locally.
 *
 *   GET /v1/forecast?lat=&lon=      everything the Tonight / Outlook screens need
 *   GET /v1/places?at=lat,lon;...   compact summaries for the Places list (≤ 12)
 *   GET /v1/snapshot                global space-weather snapshot (Sky screen, globe)
 *   GET /v1/ovation                 the aurora oval grid alone
 *   GET /v1/clouds                  global total cloud cover (globe overlay)
 *   GET /health
 */
export interface Request {
  method: string;
  path: string;
  query: Record<string, string | undefined>;
}

export interface Response {
  status: number;
  headers: Record<string, string>;
  body: string;
}

export interface AppDeps {
  snapshot: () => Promise<Snapshot | null>;
  weather: WeatherProvider;
  /** Global cloud field, refreshed by the ingest job. */
  clouds?: () => Promise<CloudGridV1 | null>;
  now?: () => Date;
}

const ATTRIBUTION = ["Space weather: NOAA Space Weather Prediction Center", "Weather: MET Norway (CC BY 4.0)"];
const MAX_PLACES = 12;

function json(status: number, body: unknown, maxAge = 0): Response {
  return {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": maxAge > 0 ? `public, max-age=${maxAge}` : "no-store",
      "Access-Control-Allow-Origin": "*",
    },
    body: JSON.stringify(body),
  };
}

function error(status: number, code: string, message: string): Response {
  const body: ErrorV1 = { error: { code, message } };
  return json(status, body);
}

function parseCoord(lat: unknown, lon: unknown): { lat: number; lon: number } | null {
  const la = Number(lat);
  const lo = Number(lon);
  if (!Number.isFinite(la) || !Number.isFinite(lo) || la < -90 || la > 90 || lo < -180 || lo > 180) return null;
  // Round to ~1 km: precise positions are never needed, stored or logged.
  return { lat: Math.round(la * 100) / 100, lon: Math.round(lo * 100) / 100 };
}

function timezoneOf(lat: number, lon: number): string | null {
  try {
    return tzLookup(lat, lon);
  } catch {
    return null;
  }
}

export function createApp(deps: AppDeps) {
  const now = deps.now ?? (() => new Date());

  async function clouds(lat: number, lon: number): Promise<CloudForecast | null> {
    try {
      return await deps.weather.cloudForecast(lat, lon);
    } catch (err) {
      log("warn", "weather_failed", { provider: deps.weather.name, error: (err as Error).message });
      return null;
    }
  }

  async function forecastFor(lat: number, lon: number, snapshot: Snapshot): Promise<ForecastV1> {
    return buildForecast({
      lat,
      lon,
      snapshot,
      clouds: await clouds(lat, lon),
      now: now(),
      timezone: timezoneOf(lat, lon),
      attribution: ATTRIBUTION,
    });
  }

  return async function handle(req: Request): Promise<Response> {
    if (req.method === "OPTIONS") return { status: 204, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET", "Access-Control-Max-Age": "86400" }, body: "" };
    if (req.method !== "GET") return error(405, "method_not_allowed", "Only GET is supported");
    const path = req.path.replace(/\/+$/, "") || "/";

    if (path === "/health") return json(200, { ok: true });
    if (path === "/v1/clouds") {
      const grid = deps.clouds ? await deps.clouds() : null;
      if (!grid) return error(503, "warming_up", "Cloud data is not available yet. Try again in a few minutes.");
      const { version, validTime, runTime, width, height, grid: data, source } = grid;
      return json(200, { version, validTime, runTime, width, height, grid: data, source } satisfies CloudGridV1, 600);
    }

    const snapshot = await deps.snapshot();
    if (!snapshot) return error(503, "warming_up", "Space weather data is not available yet. Try again in a minute.");

    switch (path) {
      case "/v1/forecast": {
        const c = parseCoord(req.query.lat, req.query.lon);
        if (!c) return error(400, "bad_location", "lat and lon are required (decimal degrees)");
        return json(200, await forecastFor(c.lat, c.lon, snapshot), 120);
      }
      case "/v1/places": {
        const parts = (req.query.at ?? "").split(";").filter(Boolean);
        if (parts.length === 0 || parts.length > MAX_PLACES) return error(400, "bad_places", `at must list 1–${MAX_PLACES} lat,lon pairs separated by ;`);
        const coords = parts.map((p) => {
          const [la, lo] = p.split(",");
          return parseCoord(la, lo);
        });
        if (coords.some((c) => c === null)) return error(400, "bad_places", "Each place must be lat,lon");
        const out: PlaceSummaryV1[] = await Promise.all(coords.map(async (c) => summarize(await forecastFor(c!.lat, c!.lon, snapshot))));
        return json(200, { version: 1, places: out }, 120);
      }
      case "/v1/snapshot":
        return json(200, snapshot, 60);
      case "/v1/ovation": {
        const body: OvationV1 = {
          version: 1,
          forecastTime: snapshot.ovation?.forecastTime ?? null,
          observationTime: snapshot.ovation?.observationTime ?? null,
          width: 360,
          height: 181,
          grid: snapshot.ovation?.grid ?? null,
        };
        return json(200, body, 60);
      }
      default:
        return error(404, "not_found", "No such endpoint");
    }
  };
}
