import { moonInfo, skyAt, type SkyState } from "../astro/sky.js";
import type { ForecastResponseV1, HourV1, LimitingFactor, VerdictLevel } from "../contract.js";
import { clamp, geomagneticLatitude, round } from "../lib/geo.js";
import { floorToHour, HOUR_MS } from "../lib/time.js";
import { kpAt } from "../sources/noaa/kp.js";
import { l1ArrivalMinutes } from "../sources/noaa/rtsw.js";
import type { CloudForecast } from "../sources/weather.js";
import { decodeGrid, type Snapshot } from "../snapshot.js";
import { activityFromKp, activityFromOvation, ovationView, solarWindBoost } from "./activity.js";

export const ATTRIBUTION = [
  "Space weather: NOAA Space Weather Prediction Center",
  "Weather: MET Norway (CC BY 4.0)",
];

/** OVATION is a 30–90 min nowcast. Its weight fades over the first hours. */
const OVATION_WEIGHT_BY_HOUR = [0.7, 0.4, 0.2];
/** Solar wind at L1 tells us about the next ~1–2 hours. */
const SOLAR_WIND_HOURS = 2;
/** Without cloud data we assume a typical sky rather than a clear one. */
const UNKNOWN_CLARITY = 0.6;

export const VERDICT_THRESHOLDS = { go: 50, maybe: 25 } as const;

export function clarityFromClouds(cloudCover: number): number {
  return (1 - clamp(cloudCover / 100)) ** 1.3;
}

function meanBz(snapshot: Snapshot, minutes: number): number | null {
  const last = snapshot.solarWind.at(-1);
  if (!last) return null;
  const cutoff = Date.parse(last.time) - minutes * 60_000;
  const values = snapshot.solarWind
    .filter((s) => Date.parse(s.time) > cutoff && s.bz !== null)
    .map((s) => s.bz as number);
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

function limitingFactor(h: HourV1): LimitingFactor | null {
  const parts: [LimitingFactor, number][] = [
    ["activity", h.activity],
    ["clouds", h.clarity ?? UNKNOWN_CLARITY],
    ["darkness", h.darkness],
  ];
  parts.sort((a, b) => a[1] - b[1]);
  const [factor, value] = parts[0]!;
  return value < 0.75 ? factor : null;
}

function headline(level: VerdictLevel, factor: LimitingFactor | null): string {
  switch (level) {
    case "go":
      return "Good chance of aurora tonight";
    case "maybe":
      return factor === "clouds"
        ? "Aurora possible, if the clouds break"
        : "Aurora possible tonight";
    case "unlikely":
      if (factor === "clouds") return "Clouds will likely hide the aurora";
      if (factor === "darkness") return "Too bright for aurora";
      return "Aurora unlikely tonight";
    case "no_darkness":
      return "No darkness in the next 24 hours";
  }
}

export interface ForecastInput {
  lat: number;
  lon: number;
  snapshot: Snapshot;
  clouds: CloudForecast | null;
  now: Date;
}

export function buildForecast({ lat, lon, snapshot, clouds, now }: ForecastInput): ForecastResponseV1 {
  const grid = snapshot.ovation ? decodeGrid(snapshot.ovation.grid) : null;
  const view = grid ? ovationView(grid, lat, lon) : null;
  const ovationActivity = view ? activityFromOvation(view.inView) : null;
  const bzAvg30m = meanBz(snapshot, 30);
  const boost = solarWindBoost(bzAvg30m);
  const cloudByHour = new Map(clouds?.hours.map((h) => [h.time, h.cloudCover]) ?? []);

  const start = floorToHour(now);
  const hourly: HourV1[] = [];
  const skies: SkyState[] = [];
  for (let i = 0; i < 24; i++) {
    const t = new Date(start.getTime() + i * HOUR_MS);
    // Sample the sky in the middle of the hour.
    const sky = skyAt(new Date(t.getTime() + HOUR_MS / 2), lat, lon);
    skies.push(sky);

    const kpPoint = kpAt(snapshot.kp.timeline, t);
    let kp = kpPoint?.kp ?? null;
    if (i === 0 && snapshot.kp.latest1m) kp = Math.max(kp ?? 0, snapshot.kp.latest1m.kp);

    let activity = kp === null ? 0 : activityFromKp(kp, lat, lon);
    const w = OVATION_WEIGHT_BY_HOUR[i];
    if (w !== undefined && ovationActivity !== null) {
      activity = w * ovationActivity + (1 - w) * activity;
    }
    if (i < SOLAR_WIND_HOURS) activity = clamp(activity + boost);

    const cloudCover = cloudByHour.get(t.toISOString()) ?? null;
    const clarity = cloudCover === null ? null : clarityFromClouds(cloudCover);
    const score = Math.round(100 * activity * (clarity ?? UNKNOWN_CLARITY) * sky.darkness);

    hourly.push({
      time: t.toISOString(),
      score,
      activity: round(activity, 3),
      clarity: clarity === null ? null : round(clarity, 3),
      darkness: round(sky.darkness, 3),
      kp,
      cloudCover,
      sunAltitude: round(sky.sunAltitude, 1),
      moonAltitude: round(sky.moonAltitude, 1),
    });
  }

  // The dark period (sun below −6°) in progress or next.
  const darkIdx = skies.findIndex((s) => s.sunAltitude < -6);
  let night: ForecastResponseV1["night"] = null;
  let nightHours: HourV1[] = [];
  if (darkIdx >= 0) {
    let end = darkIdx;
    while (end + 1 < skies.length && skies[end + 1]!.sunAltitude < -6) end++;
    nightHours = hourly.slice(darkIdx, end + 1);
    night = {
      start: hourly[darkIdx]!.time,
      end: new Date(Date.parse(hourly[end]!.time) + HOUR_MS).toISOString(),
    };
  }

  let level: VerdictLevel = "no_darkness";
  let best: HourV1 | null = null;
  for (const h of nightHours) if (!best || h.score > best.score) best = h;
  if (best) {
    level =
      best.score >= VERDICT_THRESHOLDS.go ? "go"
      : best.score >= VERDICT_THRESHOLDS.maybe ? "maybe"
      : "unlikely";
  }
  const factor = best ? limitingFactor(best) : "darkness";

  const lastWind = snapshot.solarWind.at(-1) ?? null;
  const dayAgo = now.getTime() - 24 * HOUR_MS;
  const statusOf = (k: keyof Snapshot["sources"]) => ({
    updatedAt: snapshot.sources[k].lastSuccess,
    ok: snapshot.sources[k].ok,
  });

  return {
    version: 1,
    generatedAt: now.toISOString(),
    location: {
      lat: round(lat, 2),
      lon: round(lon, 2),
      geomagneticLat: round(geomagneticLatitude(lat, lon), 1),
    },
    verdict: {
      level,
      score: best?.score ?? 0,
      bestTime: best && best.score > 0 ? best.time : null,
      limitingFactor: factor,
      headline: headline(level, factor),
    },
    now: {
      score: hourly[0]!.score,
      auroraProbability: view?.inView ?? null,
      kp: hourly[0]!.kp,
      cloudCover: hourly[0]!.cloudCover,
      sky: skies[0]!.phase,
    },
    night,
    hourly,
    kp: snapshot.kp.timeline.filter((p) => Date.parse(p.time) + 3 * HOUR_MS > dayAgo),
    solarWind: lastWind && {
      time: lastWind.time,
      bz: lastWind.bz,
      bt: lastWind.bt,
      speed: lastWind.speed,
      density: lastWind.density,
      bzAvg30m: bzAvg30m === null ? null : round(bzAvg30m, 1),
      arrivalMinutes: l1ArrivalMinutes(lastWind.speed),
    },
    moon: (() => {
      const m = moonInfo(now, lat, lon);
      return { ...m, illumination: round(m.illumination, 2), phase: round(m.phase, 3) };
    })(),
    sources: {
      ovation: statusOf("ovation"),
      kp: statusOf("kpForecast"),
      solarWind: statusOf("solarWind"),
      clouds: { updatedAt: clouds?.updatedAt ?? null, ok: clouds !== null },
    },
    attribution: ATTRIBUTION,
  };
}
