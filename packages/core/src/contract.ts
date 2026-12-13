/**
 * Public API contract, v1 — shaped by the UI, shared by iOS, Android and Web.
 *
 * Each block maps to one part of the app:
 *   verdict  → the Tonight hero ("Go out tonight", score, best window)
 *   factors  → the three factor tiles (activity, sky, darkness)
 *   hourly   → the hour-by-hour strip
 *   nights   → the 3-night outlook and the Places list
 *   live     → the "Right now" card (Kp, solar wind)
 *
 * Changes must be additive; breaking changes go to /v2.
 */

export type VerdictLevel = "go" | "maybe" | "unlikely" | "no_darkness";
export type Factor = "activity" | "clouds" | "darkness";
export type SkyPhase = "day" | "civil" | "nautical" | "astronomical" | "night";
export type ActivityLevel = "quiet" | "low" | "moderate" | "strong" | "storm";

export interface ForecastV1 {
  version: 1;
  generatedAt: string;
  location: {
    /** Rounded to 2 decimals (~1 km). Precise positions are never stored or echoed. */
    lat: number;
    lon: number;
    geomagneticLat: number;
    /** IANA time zone of the location, when known. Clients show times in it. */
    timezone: string | null;
    /**
     * Kp at which aurora becomes visible on the horizon here. Below 0: visible on
     * almost any night. Above 9: only in extreme storms.
     */
    kpNeeded: number;
  };
  /** Tonight: the dark period in progress, or the next one. */
  verdict: Verdict;
  factors: {
    activity: { level: ActivityLevel; kp: number | null; auroraProbability: number | null };
    clouds: { cloudCover: number | null };
    darkness: { sky: SkyPhase; darkFrom: string | null; darkUntil: string | null; moonIllumination: number };
  };
  /** 72 hours, hourly, starting with the current hour. */
  hourly: HourV1[];
  /** Tonight and the next two nights. */
  nights: NightV1[];
  live: LiveV1;
  moon: { illumination: number; phase: number; rise: string | null; set: string | null };
  sources: Record<"ovation" | "kp" | "solarWind" | "clouds", { updatedAt: string | null; ok: boolean }>;
  attribution: string[];
}

export interface Verdict {
  level: VerdictLevel;
  /** Best hourly score tonight, 0–100. */
  score: number;
  /** The run of good hours around the best one (ISO, UTC), or null. */
  bestStart: string | null;
  bestEnd: string | null;
  /** What holds the score back at the best hour, if anything. */
  limitingFactor: Factor | null;
  /** Short English copy. Clients may replace it with their own. */
  headline: string;
  detail: string;
}

export interface HourV1 {
  time: string;
  score: number;
  /** 0–1 components of the score. */
  activity: number;
  clarity: number | null;
  darkness: number;
  kp: number | null;
  cloudCover: number | null;
  sunAltitude: number;
  moonAltitude: number;
}

export interface NightV1 {
  /** Dark period bounds (sun below −6°), ISO UTC. */
  start: string;
  end: string;
  score: number;
  level: VerdictLevel;
  bestTime: string | null;
  kpMax: number | null;
  /** Mean cloud cover over the dark hours, or null if unknown. */
  cloudCover: number | null;
  moonIllumination: number;
  limitingFactor: Factor | null;
}

export interface LiveV1 {
  kp: number | null;
  kpTime: string | null;
  /** 3-hourly Kp from ~1 day ago to the end of the forecast. */
  kpTimeline: { time: string; kp: number; kind: "observed" | "estimated" | "predicted" }[];
  solarWind: {
    time: string;
    bz: number | null;
    bt: number | null;
    speed: number | null;
    density: number | null;
    /** Mean Bz over the last 30 minutes. */
    bzAvg30m: number | null;
    /** Minutes for solar wind measured at L1 to reach Earth. */
    arrivalMinutes: number | null;
  } | null;
  /** Last 3 hours, ~5-minute means, for sparklines. */
  solarWindSeries: { time: string; bz: number | null; speed: number | null }[];
}

/** Compact per-place summary for the Places list (batch endpoint). */
export interface PlaceSummaryV1 {
  lat: number;
  lon: number;
  level: VerdictLevel;
  score: number;
  bestStart: string | null;
  cloudCover: number | null;
  timezone: string | null;
}

export interface OvationV1 {
  version: 1;
  forecastTime: string | null;
  observationTime: string | null;
  width: 360;
  height: 181;
  /** base64 Uint8 grid, row-major, index = (lat + 90) * 360 + lon (lon 0..359). */
  grid: string | null;
}

export interface ErrorV1 {
  error: { code: string; message: string };
}
