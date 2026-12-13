import type { KpPoint } from "./noaa/kp.js";
import type { SolarWindSample } from "./noaa/rtsw.js";

export const SNAPSHOT_SCHEMA_VERSION = 1;

export type SourceName = "ovation" | "kpObserved" | "kpForecast" | "kp1m" | "solarWind";

export interface SourceStatus {
  ok: boolean;
  /** Last successful fetch (ISO). */
  lastSuccess: string | null;
  error?: string;
}

/**
 * Global, location-independent space-weather state. The backend's ingest job
 * writes one every few minutes; the web app's direct mode builds one in the
 * browser.
 */
export interface Snapshot {
  schemaVersion: typeof SNAPSHOT_SCHEMA_VERSION;
  updatedAt: string;
  ovation: {
    forecastTime: string;
    observationTime: string | null;
    /** base64 of the 360×181 Uint8 grid (see noaa/ovation.ts). */
    grid: string;
  } | null;
  kp: {
    /** Merged observed + estimated + predicted, 3-hourly, oldest first. */
    timeline: KpPoint[];
    latest1m: { time: string; kp: number } | null;
  };
  solarWind: SolarWindSample[];
  sources: Record<SourceName, SourceStatus>;
}

export function emptySnapshot(): Snapshot {
  const status = (): SourceStatus => ({ ok: false, lastSuccess: null });
  return {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    updatedAt: new Date(0).toISOString(),
    ovation: null,
    kp: { timeline: [], latest1m: null },
    solarWind: [],
    sources: {
      ovation: status(),
      kpObserved: status(),
      kpForecast: status(),
      kp1m: status(),
      solarWind: status(),
    },
  };
}

/** base64 helpers that work in Node 22+ and browsers. */
export function encodeGrid(values: Uint8Array): string {
  let s = "";
  for (let i = 0; i < values.length; i += 0x8000) {
    s += String.fromCharCode(...values.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

export function decodeGrid(base64: string): Uint8Array {
  const s = atob(base64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
