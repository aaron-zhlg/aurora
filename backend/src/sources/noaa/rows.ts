/**
 * NOAA SWPC tables come in two layouts:
 *  - legacy: an array of arrays, where the first row is the header
 *  - since the 2026 format change (NWS SCN 26-21): an array of objects
 * Both are normalised to objects with lower-case keys.
 */
export type Row = Record<string, unknown>;

export function toRows(json: unknown): Row[] {
  if (!Array.isArray(json) || json.length === 0) return [];
  const first = json[0];
  if (Array.isArray(first)) {
    const header = first.map((h) => String(h).trim().toLowerCase());
    return json.slice(1).filter(Array.isArray).map((row) => {
      const obj: Row = {};
      header.forEach((key, i) => (obj[key] = row[i]));
      return obj;
    });
  }
  return json
    .filter((r): r is Record<string, unknown> => typeof r === "object" && r !== null)
    .map((r) => {
      const obj: Row = {};
      for (const [k, v] of Object.entries(r)) obj[k.trim().toLowerCase()] = v;
      return obj;
    });
}

/** Read a numeric field. NOAA uses -9999 / -99999 / null / "" for missing values. */
export function num(row: Row, ...keys: string[]): number | null {
  for (const key of keys) {
    const raw = row[key];
    if (raw === null || raw === undefined || raw === "") continue;
    const n = typeof raw === "number" ? raw : Number(raw);
    if (!Number.isFinite(n) || n <= -9999) continue;
    return n;
  }
  return null;
}

export function str(row: Row, ...keys: string[]): string | null {
  for (const key of keys) {
    const raw = row[key];
    if (typeof raw === "string" && raw.length > 0) return raw;
  }
  return null;
}
