import { moonInfo, skyAt, type SkyState } from "../astro/sky.js";
import type {
  ActivityLevel,
  Factor,
  ForecastV1,
  HourV1,
  LiveV1,
  NightV1,
  PlaceSummaryV1,
  Verdict,
  VerdictLevel,
} from "../contract.js";
import { clamp, geomagneticLatitude, round } from "../lib/geo.js";
import { floorToHour, HOUR_MS } from "../lib/time.js";
import { kpAt } from "../noaa/kp.js";
import { l1ArrivalMinutes } from "../noaa/rtsw.js";
import { decodeGrid, type Snapshot } from "../snapshot.js";
import type { CloudForecast } from "../weather/types.js";
import { activityFromKp, activityFromOvation, kpNeeded, ovationView, solarWindKpBoost } from "./activity.js";

export const HOURS = 72;
/** OVATION is a 30–90 min nowcast; its weight fades over the first hours. */
const OVATION_WEIGHT_BY_HOUR = [0.7, 0.4, 0.2];
/** Solar wind at L1 tells us about the next ~1–2 hours. */
const SOLAR_WIND_HOURS = 2;
/** Without cloud data we assume a typical sky rather than a clear one. */
const UNKNOWN_CLARITY = 0.6;
/** Sun below this altitude (degrees) counts as dark enough to look. */
const DARK_SUN_ALTITUDE = -6;

export const VERDICT_THRESHOLDS = { go: 50, maybe: 25 } as const;

export function clarityFromClouds(cloudCover: number): number {
  return (1 - clamp(cloudCover / 100)) ** 1.3;
}

export function levelFromScore(score: number): Exclude<VerdictLevel, "no_darkness"> {
  return score >= VERDICT_THRESHOLDS.go ? "go" : score >= VERDICT_THRESHOLDS.maybe ? "maybe" : "unlikely";
}

function activityLevel(activity: number, kpMax: number | null): ActivityLevel {
  if (kpMax !== null && kpMax >= 7) return "storm";
  if (activity >= 0.8) return "strong";
  if (activity >= 0.5) return "moderate";
  if (activity >= 0.2) return "low";
  return "quiet";
}

function limitingFactor(h: HourV1): Factor | null {
  // Too little activity is the most fundamental reason: clear dark skies don't help.
  if (h.activity < 0.15) return "activity";
  const parts: [Factor, number][] = [
    ["activity", h.activity],
    ["clouds", h.clarity ?? UNKNOWN_CLARITY],
    ["darkness", h.darkness],
  ];
  parts.sort((a, b) => a[1] - b[1]);
  const [factor, value] = parts[0]!;
  return value < 0.7 ? factor : null;
}

function bzMean(snapshot: Snapshot, minutes: number): number | null {
  const last = snapshot.solarWind.at(-1);
  if (!last) return null;
  const cutoff = Date.parse(last.time) - minutes * 60_000;
  const values = snapshot.solarWind
    .filter((s) => Date.parse(s.time) > cutoff && s.bz !== null)
    .map((s) => s.bz as number);
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

function solarWindSeries(snapshot: Snapshot): LiveV1["solarWindSeries"] {
  const buckets = new Map<number, { bz: number[]; speed: number[] }>();
  for (const s of snapshot.solarWind) {
    const key = Math.floor(Date.parse(s.time) / 300_000) * 300_000;
    const b = buckets.get(key) ?? { bz: [], speed: [] };
    if (s.bz !== null) b.bz.push(s.bz);
    if (s.speed !== null) b.speed.push(s.speed);
    buckets.set(key, b);
  }
  const mean = (xs: number[]) => (xs.length ? round(xs.reduce((a, b) => a + b, 0) / xs.length, 1) : null);
  return [...buckets.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([t, b]) => ({ time: new Date(t).toISOString(), bz: mean(b.bz), speed: mean(b.speed) }));
}

export function formatTime(iso: string, timezone: string | null): string {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: timezone ?? "UTC",
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toISOString().slice(11, 16);
  }
}

function copy(
  level: VerdictLevel,
  factor: Factor | null,
  night: NightV1 | null,
  bestStart: string | null,
  bestEnd: string | null,
  timezone: string | null,
  need: number | null = null,
): { headline: string; detail: string } {
  const window =
    bestStart && bestEnd
      ? `Best between ${formatTime(bestStart, timezone)} and ${formatTime(bestEnd, timezone)}${timezone ? "" : " UTC"}.`
      : "";
  const clouds = night?.cloudCover;
  switch (level) {
    case "go":
      return {
        headline: "Go out tonight",
        detail: `Strong enough activity${clouds !== null && clouds !== undefined && clouds < 40 ? " and mostly clear skies" : ""}. ${window}`.trim(),
      };
    case "maybe":
      if (factor === "clouds")
        return { headline: "Worth watching", detail: `Activity is there, but clouds may get in the way. ${window}`.trim() };
      if (factor === "activity")
        return { headline: "Worth watching", detail: `Skies look workable, but activity is modest. ${window}`.trim() };
      return { headline: "Worth watching", detail: `A fair chance if conditions hold. ${window}`.trim() };
    case "unlikely":
      if (factor === "clouds")
        return {
          headline: "Clouds in the way",
          detail: clouds !== null && clouds !== undefined ? `Around ${clouds}% cloud through the night.` : "Cloudy through the night.",
        };
      if (factor === "darkness")
        return { headline: "Too bright tonight", detail: "Twilight and moonlight will wash out all but a strong display." };
      {
        const peak = night?.kpMax ?? null;
        const peakText = peak === null ? "" : ` Tonight's peak is Kp ${peak.toFixed(0)}.`;
        // Far from the aurora zone, the place is the reason, not a quiet sky.
        if (need !== null && (need > 9 || (peak !== null && need - peak >= 2))) {
          return {
            headline: "Out of reach tonight",
            detail:
              need > 9
                ? `Aurora reaches this far from the pole only in an extreme storm.${peakText}`
                : `Aurora would need about Kp ${Math.ceil(need)} to reach here.${peakText}`,
          };
        }
        return {
          headline: "Quiet night",
          detail: `Activity is a little too low to reach here${need !== null && need > 0 ? ` (needs about Kp ${Math.ceil(need)})` : ""}.${peakText}`,
        };
      }
    case "no_darkness":
      return { headline: "No dark sky", detail: "The sun stays too close to the horizon for aurora viewing." };
  }
}

export interface ForecastInput {
  lat: number;
  lon: number;
  snapshot: Snapshot;
  clouds: CloudForecast | null;
  now: Date;
  timezone?: string | null;
  attribution?: string[];
}

interface Computed {
  hourly: HourV1[];
  skies: SkyState[];
  nights: NightV1[];
  nightRanges: [number, number][];
  auroraProbability: number | null;
}

function compute({ lat, lon, snapshot, clouds, now }: ForecastInput): Computed {
  const grid = snapshot.ovation ? decodeGrid(snapshot.ovation.grid) : null;
  const view = grid ? ovationView(grid, lat, lon) : null;
  const ovationActivity = view ? activityFromOvation(view.inView) : null;
  const kpBoost = solarWindKpBoost(bzMean(snapshot, 30));
  const cloudByHour = new Map(clouds?.hours.map((h) => [h.time, h.cloudCover]) ?? []);

  const start = floorToHour(now);
  const hourly: HourV1[] = [];
  const skies: SkyState[] = [];
  for (let i = 0; i < HOURS; i++) {
    const t = new Date(start.getTime() + i * HOUR_MS);
    const sky = skyAt(new Date(t.getTime() + HOUR_MS / 2), lat, lon);
    skies.push(sky);

    let kp = kpAt(snapshot.kp.timeline, t)?.kp ?? null;
    if (i === 0 && snapshot.kp.latest1m) kp = Math.max(kp ?? 0, snapshot.kp.latest1m.kp);

    const effectiveKp = kp === null ? null : kp + (i < SOLAR_WIND_HOURS ? kpBoost : 0);
    let activity = effectiveKp === null ? 0 : activityFromKp(effectiveKp, lat, lon);
    const w = OVATION_WEIGHT_BY_HOUR[i];
    if (w !== undefined && ovationActivity !== null) activity = w * ovationActivity + (1 - w) * activity;

    const cloudCover = cloudByHour.get(t.toISOString()) ?? null;
    const clarity = cloudCover === null ? null : clarityFromClouds(cloudCover);
    hourly.push({
      time: t.toISOString(),
      score: Math.round(100 * activity * (clarity ?? UNKNOWN_CLARITY) * sky.darkness),
      activity: round(activity, 3),
      clarity: clarity === null ? null : round(clarity, 3),
      darkness: round(sky.darkness, 3),
      kp: kp === null ? null : round(kp, 2),
      cloudCover,
      sunAltitude: round(sky.sunAltitude, 1),
      moonAltitude: round(sky.moonAltitude, 1),
    });
  }

  // Group hours into nights, split at local solar noon (no time zone needed).
  const nightKey = (iso: string) => Math.floor((Date.parse(iso) + (lon / 15) * HOUR_MS - 12 * HOUR_MS) / (24 * HOUR_MS));
  const groups = new Map<number, number[]>();
  hourly.forEach((h, i) => {
    if (skies[i]!.sunAltitude >= DARK_SUN_ALTITUDE) return;
    const k = nightKey(h.time);
    groups.set(k, [...(groups.get(k) ?? []), i]);
  });

  const nights: NightV1[] = [];
  const nightRanges: [number, number][] = [];
  const ordered = [...groups.keys()].sort((a, b) => a - b).map((k) => groups.get(k)!);
  // A night with under 2 dark hours left is ending: "tonight" is the next one.
  if (ordered.length > 1 && ordered[0]!.length < 2) ordered.shift();
  for (const idx of ordered) {
    if (nights.length === 3) break;
    const first = idx[0]!;
    const last = idx.at(-1)!;
    const hours = idx.map((i) => hourly[i]!);
    const best = hours.reduce((a, b) => (b.score > a.score ? b : a));
    const cloudy = hours.filter((h) => h.cloudCover !== null).map((h) => h.cloudCover as number);
    const kps = hours.filter((h) => h.kp !== null).map((h) => h.kp as number);
    nights.push({
      start: hourly[first]!.time,
      end: new Date(Date.parse(hourly[last]!.time) + HOUR_MS).toISOString(),
      score: best.score,
      level: levelFromScore(best.score),
      bestTime: best.score > 0 ? best.time : null,
      kpMax: kps.length ? round(Math.max(...kps), 1) : null,
      cloudCover: cloudy.length ? Math.round(cloudy.reduce((a, b) => a + b, 0) / cloudy.length) : null,
      moonIllumination: round(skies[hourly.indexOf(best)]!.moonIllumination, 2),
      limitingFactor: limitingFactor(best),
    });
    nightRanges.push([first, last]);
  }
  return { hourly, skies, nights, nightRanges, auroraProbability: view?.inView ?? null };
}

function verdictFor(c: Computed, timezone: string | null, need: number): Verdict {
  const night = c.nights[0] ?? null;
  const range = c.nightRanges[0];
  if (!night || !range) {
    const { headline, detail } = copy("no_darkness", "darkness", null, null, null, timezone);
    return { level: "no_darkness", score: 0, bestStart: null, bestEnd: null, limitingFactor: "darkness", headline, detail };
  }
  let bestStart: string | null = null;
  let bestEnd: string | null = null;
  if (night.level !== "unlikely" && night.bestTime) {
    const bestIdx = c.hourly.findIndex((h) => h.time === night.bestTime);
    const floor = Math.max(VERDICT_THRESHOLDS.maybe, night.score * 0.75);
    let a = bestIdx;
    let b = bestIdx;
    while (a - 1 >= range[0] && c.hourly[a - 1]!.score >= floor) a--;
    while (b + 1 <= range[1] && c.hourly[b + 1]!.score >= floor) b++;
    bestStart = c.hourly[a]!.time;
    bestEnd = new Date(Date.parse(c.hourly[b]!.time) + HOUR_MS).toISOString();
  }
  const { headline, detail } = copy(night.level, night.limitingFactor, night, bestStart, bestEnd, timezone, need);
  return {
    level: night.level,
    score: night.score,
    bestStart,
    bestEnd,
    limitingFactor: night.limitingFactor,
    headline,
    detail,
  };
}

export const DEFAULT_ATTRIBUTION = [
  "Space weather: NOAA Space Weather Prediction Center",
  "Weather: MET Norway (CC BY 4.0)",
];

export function buildForecast(input: ForecastInput): ForecastV1 {
  const { lat, lon, snapshot, clouds, now } = input;
  const timezone = input.timezone ?? clouds?.timezone ?? null;
  const c = compute(input);
  const verdict = verdictFor(c, timezone, kpNeeded(lat, lon));
  const tonight = c.nights[0] ?? null;
  const range = c.nightRanges[0];
  const tonightHours = range ? c.hourly.slice(range[0], range[1] + 1) : [];
  const maxActivity = tonightHours.reduce((m, h) => Math.max(m, h.activity), c.hourly[0]!.activity);

  const lastWind = snapshot.solarWind.at(-1) ?? null;
  const bzAvg30m = bzMean(snapshot, 30);
  const dayAgo = now.getTime() - 24 * HOUR_MS;
  const status = (k: keyof Snapshot["sources"]) => ({
    updatedAt: snapshot.sources[k].lastSuccess,
    ok: snapshot.sources[k].ok,
  });
  const moon = moonInfo(now, lat, lon);

  return {
    version: 1,
    generatedAt: now.toISOString(),
    location: {
      lat: round(lat, 2),
      lon: round(lon, 2),
      geomagneticLat: round(geomagneticLatitude(lat, lon), 1),
      timezone,
      kpNeeded: round(kpNeeded(lat, lon), 1),
    },
    verdict,
    factors: {
      activity: {
        level: activityLevel(maxActivity, tonight?.kpMax ?? null),
        kp: tonight?.kpMax ?? c.hourly[0]!.kp,
        auroraProbability: c.auroraProbability,
      },
      clouds: { cloudCover: tonight?.cloudCover ?? c.hourly[0]!.cloudCover },
      darkness: {
        sky: c.skies[0]!.phase,
        darkFrom: tonight?.start ?? null,
        darkUntil: tonight?.end ?? null,
        moonIllumination: round(moon.illumination, 2),
      },
    },
    hourly: c.hourly,
    nights: c.nights,
    live: {
      kp: c.hourly[0]!.kp,
      kpTime: snapshot.kp.latest1m?.time ?? null,
      kpTimeline: snapshot.kp.timeline.filter((p) => Date.parse(p.time) + 3 * HOUR_MS > dayAgo),
      solarWind: lastWind && {
        time: lastWind.time,
        bz: lastWind.bz,
        bt: lastWind.bt,
        speed: lastWind.speed,
        density: lastWind.density,
        bzAvg30m: bzAvg30m === null ? null : round(bzAvg30m, 1),
        arrivalMinutes: l1ArrivalMinutes(lastWind.speed),
      },
      solarWindSeries: solarWindSeries(snapshot),
    },
    moon: { ...moon, illumination: round(moon.illumination, 2), phase: round(moon.phase, 3) },
    sources: {
      ovation: status("ovation"),
      kp: status("kpForecast"),
      solarWind: status("solarWind"),
      clouds: { updatedAt: clouds?.updatedAt ?? null, ok: clouds !== null },
    },
    attribution: input.attribution ?? DEFAULT_ATTRIBUTION,
  };
}

export function summarize(f: ForecastV1): PlaceSummaryV1 {
  return {
    lat: f.location.lat,
    lon: f.location.lon,
    level: f.verdict.level,
    score: f.verdict.score,
    bestStart: f.verdict.bestStart,
    cloudCover: f.factors.clouds.cloudCover,
    timezone: f.location.timezone,
  };
}
