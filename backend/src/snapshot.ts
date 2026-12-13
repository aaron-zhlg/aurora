import type { KpPoint } from "./sources/noaa/kp.js";
import type { SolarWindSample } from "./sources/noaa/rtsw.js";

export const SNAPSHOT_KEY = "space-weather/latest.json";
export const SNAPSHOT_SCHEMA_VERSION = 1;

export type SourceName = "ovation" | "kpObserved" | "kpForecast" | "kp1m" | "solarWind";

export interface SourceStatus {
  ok: boolean;
  /** Last successful fetch (ISO). */
  lastSuccess: string | null;
  error?: string;
}

/**
 * Global space-weather state, written by the ingest job every few minutes and
 * read by the API. Location-independent.
 */
export interface Snapshot {
  schemaVersion: typeof SNAPSHOT_SCHEMA_VERSION;
  updatedAt: string;
  ovation: {
    forecastTime: string;
    observationTime: string | null;
    /** base64 of the 360×181 Uint8 grid (see sources/noaa/ovation.ts). */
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

export function decodeGrid(base64: string): Uint8Array {
  return new Uint8Array(Buffer.from(base64, "base64"));
}

export function encodeGrid(values: Uint8Array): string {
  return Buffer.from(values).toString("base64");
}
