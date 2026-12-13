import {
  buildForecast,
  collectSnapshot,
  defaultFetcher,
  demoCloudGrid,
  demoClouds,
  fetchGfsClouds,
  type CloudGridV1,
  demoSnapshot,
  fetchOpenMeteoClouds,
  type CloudForecast,
  type ForecastV1,
  type Snapshot,
} from "@aurora/core";
import type { Place } from "./places";

/**
 * Where the app gets its data:
 *  - "api":    the Aurora backend (VITE_API_BASE), the production path
 *  - "direct": NOAA + Open-Meteo straight from the browser, no backend needed
 *  - "demo":   generated sample data, when live data can't be reached
 */
export type Mode = "api" | "direct" | "demo";

export interface SpaceWeather {
  snapshot: Snapshot;
  mode: Mode;
}

/** Set VITE_DATA_MODE=api to use the backend; VITE_API_BASE defaults to same origin. */
const API_MODE = import.meta.env.VITE_DATA_MODE === "api";
const API_BASE = ((import.meta.env.VITE_API_BASE as string | undefined) ?? "").replace(/\/$/, "");
const SNAPSHOT_TTL_MS = 5 * 60_000;

let cached: { at: number; value: Promise<SpaceWeather> } | null = null;
let forcedDemo = false;

export function preferredMode(): Mode {
  if (forcedDemo) return "demo";
  return API_MODE ? "api" : "direct";
}

async function loadSnapshot(): Promise<SpaceWeather> {
  if (preferredMode() === "demo") return { snapshot: demoSnapshot(), mode: "demo" };
  if (API_MODE) {
    const res = await fetch(`${API_BASE}/v1/snapshot`);
    if (!res.ok) throw new Error(`API error ${res.status}`);
    return { snapshot: (await res.json()) as Snapshot, mode: "api" };
  }
  try {
    const snapshot = await collectSnapshot({ fetcher: defaultFetcher });
    if (!Object.values(snapshot.sources).some((s) => s.ok)) throw new Error("No live sources reachable");
    return { snapshot, mode: "direct" };
  } catch {
    // Sandboxed preview or offline: fall back to clearly labelled sample data.
    forcedDemo = true;
    return { snapshot: demoSnapshot(), mode: "demo" };
  }
}

export function spaceWeather(force = false): Promise<SpaceWeather> {
  const now = Date.now();
  if (!force && cached && now - cached.at < SNAPSHOT_TTL_MS) return cached.value;
  const value = loadSnapshot();
  cached = { at: now, value };
  value.catch(() => (cached = null));
  return value;
}

const cloudCache = new Map<string, { at: number; value: Promise<CloudForecast | null> }>();

function clouds(place: Place, mode: Mode): Promise<CloudForecast | null> {
  if (mode === "demo") return Promise.resolve(demoClouds(place.lat, place.lon));
  const key = `${place.lat.toFixed(1)},${place.lon.toFixed(1)}`;
  const hit = cloudCache.get(key);
  if (hit && Date.now() - hit.at < 30 * 60_000) return hit.value;
  const value = fetchOpenMeteoClouds(defaultFetcher, place.lat, place.lon).catch(() => null);
  cloudCache.set(key, { at: Date.now(), value });
  return value;
}

let cloudGrid: { at: number; value: Promise<CloudGridV1> } | null = null;

/** Global cloud cover for the globe: from the backend, or straight from NOAA in direct mode. */
export function loadCloudGrid(mode: Mode): Promise<CloudGridV1> {
  if (cloudGrid && Date.now() - cloudGrid.at < 15 * 60_000) return cloudGrid.value;
  const value =
    mode === "demo"
      ? Promise.resolve(demoCloudGrid())
      : mode === "api"
        ? fetch(`${API_BASE}/v1/clouds`).then((r) => {
            if (!r.ok) throw new Error(`Cloud data unavailable (${r.status})`);
            return r.json() as Promise<CloudGridV1>;
          })
        : fetchGfsClouds(defaultFetcher);
  cloudGrid = { at: Date.now(), value };
  value.catch(() => (cloudGrid = null));
  return value;
}

export interface LoadedForecast {
  forecast: ForecastV1;
  snapshot: Snapshot;
  mode: Mode;
}

export async function loadForecast(place: Place, force = false): Promise<LoadedForecast> {
  const sw = await spaceWeather(force);
  if (sw.mode === "api") {
    const res = await fetch(`${API_BASE}/v1/forecast?lat=${place.lat}&lon=${place.lon}`);
    if (!res.ok) throw new Error(`API error ${res.status}`);
    return { forecast: (await res.json()) as ForecastV1, snapshot: sw.snapshot, mode: "api" };
  }
  const cloud = await clouds(place, sw.mode);
  const forecast = buildForecast({
    lat: place.lat,
    lon: place.lon,
    snapshot: sw.snapshot,
    clouds: cloud,
    now: new Date(),
    timezone: place.timezone ?? cloud?.timezone ?? null,
    attribution: [
      "Space weather: NOAA Space Weather Prediction Center",
      sw.mode === "demo" ? "Sample data — live data unavailable here" : "Weather: Open-Meteo (CC BY 4.0)",
    ],
  });
  return { forecast, snapshot: sw.snapshot, mode: sw.mode };
}
