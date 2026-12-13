import { parseUtc } from "../../lib/time.js";
import { num, toRows, type Row } from "./rows.js";

/**
 * Real-time solar wind (DSCOVR / ACE at L1). The legacy
 * /products/solar-wind/{mag,plasma}-*.json files were retired in 2026 and replaced
 * by these RTSW files: lists of named records, newest first, with several
 * spacecraft mixed together and an `active` flag on the operational source.
 */
export const RTSW_PATHS = {
  mag: "/json/rtsw/rtsw_mag_1m.json",
  wind: "/json/rtsw/rtsw_wind_1m.json",
} as const;

export interface SolarWindSample {
  time: string;
  /** IMF Bz in GSM coordinates (nT). Negative (southward) drives aurora. */
  bz: number | null;
  bt: number | null;
  /** Bulk speed (km/s). */
  speed: number | null;
  /** Proton density (p/cm³). */
  density: number | null;
  source: string | null;
}

function isActive(row: Row): boolean {
  const a = row["active"];
  if (a === undefined || a === null) return true;
  return a === true || a === 1 || a === "true" || a === "1";
}

function minuteKey(row: Row): string | null {
  const t = parseUtc(row["time_tag"]);
  if (!t) return null;
  t.setUTCSeconds(0, 0);
  return t.toISOString();
}

/** Join magnetometer and plasma records by minute, keeping only active-source data. */
export function parseRtsw(magJson: unknown, windJson: unknown, keepMinutes = 180): SolarWindSample[] {
  const samples = new Map<string, SolarWindSample>();
  const get = (time: string): SolarWindSample => {
    let s = samples.get(time);
    if (!s) {
      s = { time, bz: null, bt: null, speed: null, density: null, source: null };
      samples.set(time, s);
    }
    return s;
  };

  for (const row of toRows(magJson)) {
    if (!isActive(row)) continue;
    const time = minuteKey(row);
    if (!time) continue;
    const s = get(time);
    s.bz = num(row, "bz_gsm", "bz");
    s.bt = num(row, "bt");
    s.source ??= typeof row["source"] === "string" ? row["source"] : null;
  }
  for (const row of toRows(windJson)) {
    if (!isActive(row)) continue;
    const time = minuteKey(row);
    if (!time) continue;
    const s = get(time);
    s.speed = num(row, "proton_speed", "speed");
    s.density = num(row, "proton_density", "density");
    s.source ??= typeof row["source"] === "string" ? row["source"] : null;
  }

  const sorted = [...samples.values()].sort((a, b) => a.time.localeCompare(b.time));
  const last = sorted.at(-1);
  if (!last) return [];
  const cutoff = Date.parse(last.time) - keepMinutes * 60_000;
  return sorted.filter((s) => Date.parse(s.time) > cutoff);
}

/** L1 is ~1.5 million km upstream; travel time at the given speed, in minutes. */
export function l1ArrivalMinutes(speedKmS: number | null): number | null {
  if (!speedKmS || speedKmS < 100) return null;
  return Math.round(1_500_000 / speedKmS / 60);
}
