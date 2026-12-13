import { parseUtc } from "../../lib/time.js";
import { num, str, toRows } from "./rows.js";

export type KpKind = "observed" | "estimated" | "predicted";

export interface KpPoint {
  /** Start of the 3-hour period (ISO, UTC). */
  time: string;
  kp: number;
  kind: KpKind;
}

export const KP_PATHS = {
  observed: "/products/noaa-planetary-k-index.json",
  forecast: "/products/noaa-planetary-k-index-forecast.json",
  estimated1m: "/json/planetary_k_index_1m.json",
} as const;

function kindOf(value: string | null, fallback: KpKind): KpKind {
  const v = value?.toLowerCase() ?? "";
  if (v.startsWith("obs")) return "observed";
  if (v.startsWith("est")) return "estimated";
  if (v.startsWith("pred")) return "predicted";
  return fallback;
}

/** Parse the 3-hourly Kp products (observed history or the 3-day forecast). */
export function parseKpTable(json: unknown, fallbackKind: KpKind): KpPoint[] {
  const points: KpPoint[] = [];
  for (const row of toRows(json)) {
    const time = parseUtc(row["time_tag"]);
    const kp = num(row, "kp", "kp_index", "estimated_kp");
    if (!time || kp === null || kp < 0 || kp > 9.5) continue;
    points.push({
      time: time.toISOString(),
      kp,
      kind: kindOf(str(row, "observed", "kind", "type"), fallbackKind),
    });
  }
  points.sort((a, b) => a.time.localeCompare(b.time));
  return points;
}

/** Latest value of the 1-minute estimated Kp. */
export function parseKp1m(json: unknown): { time: string; kp: number } | null {
  let latest: { time: Date; kp: number } | null = null;
  for (const row of toRows(json)) {
    const time = parseUtc(row["time_tag"]);
    const kp = num(row, "estimated_kp", "kp_index", "kp");
    if (!time || kp === null) continue;
    if (!latest || time > latest.time) latest = { time, kp };
  }
  return latest ? { time: latest.time.toISOString(), kp: latest.kp } : null;
}

/**
 * Merge observed history and forecast into one timeline. Where both cover the
 * same period, observed values win over estimated and predicted ones.
 */
export function mergeKp(observed: KpPoint[], forecast: KpPoint[]): KpPoint[] {
  const rank: Record<KpKind, number> = { observed: 3, estimated: 2, predicted: 1 };
  const byTime = new Map<string, KpPoint>();
  for (const p of [...forecast, ...observed]) {
    const existing = byTime.get(p.time);
    if (!existing || rank[p.kind] > rank[existing.kind]) byTime.set(p.time, p);
  }
  return [...byTime.values()].sort((a, b) => a.time.localeCompare(b.time));
}

/** Kp for the 3-hour period containing `at`, or null if not covered. */
export function kpAt(points: KpPoint[], at: Date): KpPoint | null {
  const t = at.getTime();
  for (const p of points) {
    const start = Date.parse(p.time);
    if (t >= start && t < start + 3 * 3_600_000) return p;
  }
  return null;
}
