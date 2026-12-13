import { clamp, geomagneticLatitude, haversineKm } from "../lib/geo.js";
import { ovationAt } from "../sources/noaa/ovation.js";

/**
 * Aurora at ~110–300 km altitude is visible above the horizon from up to roughly
 * 1000 km away. Probability from OVATION cells is weighted down linearly with
 * distance, and the best cell in view wins.
 */
export const VIEW_RADIUS_KM = 1000;

export interface OvationView {
  /** Best distance-weighted probability in view, 0–100. */
  inView: number;
  /** Probability directly overhead, 0–100. */
  overhead: number;
}

export function ovationView(grid: Uint8Array, lat: number, lon: number): OvationView {
  const overhead = ovationAt(grid, lat, lon);
  let best = overhead;
  const dLat = Math.ceil(VIEW_RADIUS_KM / 111);
  for (let la = Math.round(lat) - dLat; la <= Math.round(lat) + dLat; la++) {
    if (la < -90 || la > 90) continue;
    const cos = Math.max(0.05, Math.cos((la * Math.PI) / 180));
    const dLon = Math.min(180, Math.ceil(VIEW_RADIUS_KM / (111 * cos)));
    for (let lo = Math.round(lon) - dLon; lo <= Math.round(lon) + dLon; lo++) {
      const p = ovationAt(grid, la, lo);
      if (p <= best) continue;
      const d = haversineKm(lat, lon, la, lo);
      if (d >= VIEW_RADIUS_KM) continue;
      best = Math.max(best, p * (1 - d / VIEW_RADIUS_KM));
    }
  }
  return { inView: Math.round(best), overhead };
}

/** OVATION probability → activity 0–1. ~40 % in view is treated as a sure sighting. */
export function activityFromOvation(inView: number): number {
  return clamp(inView / 40);
}

/**
 * Approximate geomagnetic latitude of the equatorward edge of the auroral oval
 * for a given Kp (overhead aurora). Fits the commonly used SWPC Kp map:
 * Kp 0 → ~66.5°, Kp 5 → ~56.5°, Kp 9 → ~48.5°.
 */
export function ovalEdgeLatitude(kp: number): number {
  return 66.5 - 2 * kp;
}

/**
 * Kp-based activity for a location, 0–1. Aurora at the oval edge is visible low
 * on the horizon from ~3–4° further equatorward, so the curve is centred 3°
 * equatorward of the edge.
 */
export function activityFromKp(kp: number, lat: number, lon: number): number {
  const margin = Math.abs(geomagneticLatitude(lat, lon)) - ovalEdgeLatitude(kp);
  return 1 / (1 + Math.exp(-(margin + 3) / 1.2));
}

/**
 * Southward IMF (negative Bz) couples solar wind energy into the magnetosphere.
 * Sustained Bz below −5 nT is a strong short-term signal. Returns an additive
 * boost for the next hour or two.
 */
export function solarWindBoost(avgBz: number | null): number {
  if (avgBz === null || avgBz > -3) return 0;
  return clamp((-avgBz - 3) / 7, 0, 1) * 0.25;
}
