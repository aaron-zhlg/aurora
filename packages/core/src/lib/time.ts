/**
 * Parse an upstream UTC timestamp. NOAA uses several layouts:
 * "2026-12-13 03:00:00", "2026-12-13T03:00:00", "2026-12-13T03:00:00Z",
 * "2026-12-13 03:00:00.000".
 */
export function parseUtc(value: unknown): Date | null {
  if (typeof value !== "string" || value.length < 10) return null;
  let s = value.trim().replace(" ", "T");
  if (!/[zZ]|[+-]\d\d:?\d\d$/.test(s)) s += "Z";
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

export const HOUR_MS = 3_600_000;

export function floorToHour(d: Date): Date {
  return new Date(Math.floor(d.getTime() / HOUR_MS) * HOUR_MS);
}
