import { clamp, geomagneticLatitude, haversineKm } from "../lib/geo.js";
import { ovationAt } from "../noaa/ovation.js";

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
 * (aurora overhead) for a given Kp. Aurora at that edge is visible low on the
 * horizon from ~3° further equatorward, which gives the familiar "view line":
 * Kp 3 → ~60°, Kp 5 → ~56°, Kp 7 → ~52°, Kp 9 → ~48° geomagnetic.
 */
export function ovalEdgeLatitude(kp: number): number {
  return 69 - 2 * kp;
}

/**
 * Kp-based activity for a location, 0–1: can the aurora be seen from here, and
 * how bright is it likely to be.
 *
 * Visibility: aurora at the oval edge is visible low on the horizon from ~3–4°
 * further equatorward, so the curve is centred 3° equatorward of the edge.
 * Brightness: even well inside the oval, a quiet night (Kp 1–2) is faint, so
 * intensity rises with Kp up to Kp 5.
 */
export function activityFromKp(kp: number, lat: number, lon: number): number {
  const margin = Math.abs(geomagneticLatitude(lat, lon)) - ovalEdgeLatitude(kp);
  const visibility = 1 / (1 + Math.exp(-(margin + 3) / 1.2));
  const intensity = 0.55 + 0.45 * clamp(kp / 5);
  return visibility * intensity;
}

/**
 * Southward IMF (negative Bz) couples solar wind energy into the magnetosphere.
 * Sustained Bz below −3 nT is a short-term signal that activity is about to rise,
 * expressed as extra Kp for the next hour or two (up to +1.5 at −10 nT).
 */
export function solarWindKpBoost(avgBz: number | null): number {
  if (avgBz === null || avgBz > -3) return 0;
  return clamp((-avgBz - 3) / 7) * 1.5;
}

/** Kp at which aurora reaches the horizon at this location (inverse of the curve above). */
export function kpNeeded(lat: number, lon: number): number {
  return (ovalEdgeLatitude(0) - 3 - Math.abs(geomagneticLatitude(lat, lon))) / 2;
}
