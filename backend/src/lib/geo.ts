const DEG = Math.PI / 180;
const EARTH_RADIUS_KM = 6371;

export function toRad(deg: number): number {
  return deg * DEG;
}

export function toDeg(rad: number): number {
  return rad / DEG;
}

/** Great-circle distance in kilometres. */
export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * North geomagnetic (dipole) pole, IGRF epoch 2025. The dipole drifts slowly
 * (~0.05°/yr), which is negligible for aurora visibility estimates.
 */
export const GEOMAGNETIC_POLE = { lat: 80.8, lon: -72.7 };

/** Geomagnetic (centred dipole) latitude in degrees. Negative in the south. */
export function geomagneticLatitude(lat: number, lon: number): number {
  const p = GEOMAGNETIC_POLE;
  const s =
    Math.sin(toRad(lat)) * Math.sin(toRad(p.lat)) +
    Math.cos(toRad(lat)) * Math.cos(toRad(p.lat)) * Math.cos(toRad(lon - p.lon));
  return toDeg(Math.asin(Math.max(-1, Math.min(1, s))));
}

/** Normalise longitude to [-180, 180). */
export function normLon(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

export function clamp(x: number, lo = 0, hi = 1): number {
  return Math.min(hi, Math.max(lo, x));
}

export function round(x: number, digits = 0): number {
  const f = 10 ** digits;
  return Math.round(x * f) / f;
}
