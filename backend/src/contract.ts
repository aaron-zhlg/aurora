/**
 * Public API contract, v1. Shared by iOS, Android and Web clients.
 * Changes must be additive; breaking changes go to /v2.
 */

export type VerdictLevel = "go" | "maybe" | "unlikely" | "no_darkness";
export type LimitingFactor = "activity" | "clouds" | "darkness";
export type SkyPhaseV1 = "day" | "civil" | "nautical" | "astronomical" | "night";

export interface ForecastResponseV1 {
  version: 1;
  generatedAt: string;
  location: {
    /** Rounded to 2 decimals (~1 km) — precise positions are never stored or echoed. */
    lat: number;
    lon: number;
    geomagneticLat: number;
  };
  verdict: {
    level: VerdictLevel;
    /** Best hourly score in the next dark period, 0–100. */
    score: number;
    /** Start of the best hour (ISO, UTC), or null. Clients format in local time. */
    bestTime: string | null;
    /** What holds the score back at the best hour, if anything. */
    limitingFactor: LimitingFactor | null;
    /** Short English headline. Clients may replace it with their own copy. */
    headline: string;
  };
  now: {
    score: number;
    /** Distance-weighted OVATION probability of visible aurora in view, 0–100. */
    auroraProbability: number | null;
    kp: number | null;
    cloudCover: number | null;
    sky: SkyPhaseV1;
  };
  /** Dark period (sun below −6°) that is in progress or next, within 24 h. */
  night: { start: string; end: string } | null;
  /** Next 24 hours, hourly, starting with the current hour. */
  hourly: HourV1[];
  /** 3-hourly Kp from ~1 day ago to the end of the NOAA forecast. */
  kp: { time: string; kp: number; kind: "observed" | "estimated" | "predicted" }[];
  solarWind: {
    time: string;
    bz: number | null;
    bt: number | null;
    speed: number | null;
    density: number | null;
    /** Mean Bz over the last 30 minutes. */
    bzAvg30m: number | null;
    /** Minutes for the solar wind measured at L1 to reach Earth. */
    arrivalMinutes: number | null;
  } | null;
  moon: { illumination: number; phase: number; rise: string | null; set: string | null };
  sources: Record<string, { updatedAt: string | null; ok: boolean }>;
  attribution: string[];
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

export interface SpaceWeatherResponseV1 {
  version: 1;
  generatedAt: string;
  kpNow: number | null;
  kp: ForecastResponseV1["kp"];
  solarWind: ForecastResponseV1["solarWind"];
  ovationForecastTime: string | null;
}

export interface ErrorResponse {
  error: { code: string; message: string };
}
