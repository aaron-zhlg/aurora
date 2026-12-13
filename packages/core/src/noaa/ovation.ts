import { z } from "zod";
import { parseUtc } from "../lib/time.js";

export const OVATION_PATH = "/json/ovation_aurora_latest.json";

/** 1° grid: 360 longitudes (0..359) × 181 latitudes (-90..90). */
export const OVATION_WIDTH = 360;
export const OVATION_HEIGHT = 181;
/**
 * The feed carries a faint band of 1–3 % around the equator: model noise. Visible
 * aurora has never been recorded this close to it (the record, in 1859 and 1921,
 * is ~20° geomagnetic), so values equatorward of this are dropped.
 */
export const OVATION_MIN_ABS_LAT = 20;

export interface OvationGrid {
  forecastTime: string;
  observationTime: string | null;
  /** Probability of visible aurora (0–100), row-major: index = (lat + 90) * 360 + lon. */
  values: Uint8Array;
}

const schema = z.object({
  "Forecast Time": z.string(),
  "Observation Time": z.string().optional(),
  coordinates: z.array(z.array(z.number()).min(3)).min(1000),
});

export function parseOvation(json: unknown): OvationGrid {
  const data = schema.parse(json);
  const forecast = parseUtc(data["Forecast Time"]);
  if (!forecast) throw new Error(`Unparseable OVATION forecast time: ${data["Forecast Time"]}`);
  const values = new Uint8Array(OVATION_WIDTH * OVATION_HEIGHT);
  for (const c of data.coordinates) {
    const lon = Math.round(c[0]!);
    const lat = Math.round(c[1]!);
    const p = c[2]!;
    if (lat < -90 || lat > 90 || Math.abs(lat) < OVATION_MIN_ABS_LAT) continue;
    const x = ((lon % 360) + 360) % 360;
    values[(lat + 90) * OVATION_WIDTH + x] = Math.max(0, Math.min(100, Math.round(p)));
  }
  return {
    forecastTime: forecast.toISOString(),
    observationTime: parseUtc(data["Observation Time"])?.toISOString() ?? null,
    values,
  };
}

/** Probability (0–100) at an integer grid cell. Longitude is wrapped. */
export function ovationAt(values: Uint8Array, lat: number, lon: number): number {
  const y = Math.round(lat) + 90;
  if (y < 0 || y >= OVATION_HEIGHT) return 0;
  const x = ((Math.round(lon) % 360) + 360) % 360;
  return values[y * OVATION_WIDTH + x] ?? 0;
}
