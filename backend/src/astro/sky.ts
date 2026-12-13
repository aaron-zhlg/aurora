import * as SunCalc from "suncalc";
import { clamp, toDeg } from "../lib/geo.js";

export type SkyPhase = "day" | "civil" | "nautical" | "astronomical" | "night";

export interface SkyState {
  sunAltitude: number;
  moonAltitude: number;
  /** Illuminated fraction of the moon, 0–1. */
  moonIllumination: number;
  phase: SkyPhase;
  /**
   * How dark the sky is for aurora viewing, 0–1. Bright aurora is visible in
   * nautical twilight; faint aurora needs astronomical darkness. A high, bright
   * moon washes out faint aurora.
   */
  darkness: number;
}

export function skyPhase(sunAltitude: number): SkyPhase {
  if (sunAltitude > -0.833) return "day";
  if (sunAltitude > -6) return "civil";
  if (sunAltitude > -12) return "nautical";
  if (sunAltitude > -18) return "astronomical";
  return "night";
}

/** Piecewise-linear darkness from sun altitude (degrees). */
export function sunDarkness(sunAltitude: number): number {
  const points: [number, number][] = [
    [-4, 0],
    [-8, 0.4],
    [-12, 0.8],
    [-16, 1],
  ];
  if (sunAltitude >= points[0]![0]) return 0;
  for (let i = 1; i < points.length; i++) {
    const [a0, d0] = points[i - 1]!;
    const [a1, d1] = points[i]!;
    if (sunAltitude >= a1) return d0 + ((sunAltitude - a0) / (a1 - a0)) * (d1 - d0);
  }
  return 1;
}

export function skyAt(date: Date, lat: number, lon: number): SkyState {
  const sunAltitude = toDeg(SunCalc.getPosition(date, lat, lon).altitude);
  const moonAltitude = toDeg(SunCalc.getMoonPosition(date, lat, lon).altitude);
  const moonIllumination = SunCalc.getMoonIllumination(date).fraction;
  const moonGlare = moonIllumination * Math.max(0, Math.sin((moonAltitude * Math.PI) / 180));
  const darkness = clamp(sunDarkness(sunAltitude) * (1 - 0.35 * moonGlare));
  return { sunAltitude, moonAltitude, moonIllumination, phase: skyPhase(sunAltitude), darkness };
}

export interface MoonInfo {
  illumination: number;
  /** 0 = new, 0.25 = first quarter, 0.5 = full, 0.75 = last quarter. */
  phase: number;
  rise: string | null;
  set: string | null;
}

export function moonInfo(date: Date, lat: number, lon: number): MoonInfo {
  const ill = SunCalc.getMoonIllumination(date);
  const times = SunCalc.getMoonTimes(date, lat, lon, true);
  return {
    illumination: ill.fraction,
    phase: ill.phase,
    rise: times.rise ? times.rise.toISOString() : null,
    set: times.set ? times.set.toISOString() : null,
  };
}
