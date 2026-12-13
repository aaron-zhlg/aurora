import { geomagneticLatitude } from "./lib/geo.js";
import { floorToHour, HOUR_MS } from "./lib/time.js";
import type { KpPoint } from "./noaa/kp.js";
import { OVATION_HEIGHT, OVATION_WIDTH } from "./noaa/ovation.js";
import type { SolarWindSample } from "./noaa/rtsw.js";
import { ovalEdgeLatitude } from "./model/activity.js";
import { emptySnapshot, encodeGrid, type Snapshot } from "./snapshot.js";
import type { CloudGridV1 } from "./weather/gfs.js";
import type { CloudForecast } from "./weather/types.js";

/**
 * Plausible synthetic data, for previews where live data can't be fetched (design
 * reviews, sandboxed pages, offline). Never presented as real: the UI labels it.
 */

/** A smooth Kp curve that builds to a moderate storm late on the first night. */
function demoKp(t: number, now: number): number {
  const h = (t - now) / HOUR_MS;
  const storm = 3.2 * Math.exp(-(((h - 6) / 10) ** 2));
  const background = 2.3 + 0.6 * Math.sin(h / 9);
  return Math.max(0.3, Math.min(8.7, Math.round((background + storm) * 3) / 3));
}

export function demoSnapshot(now = new Date()): Snapshot {
  const snap = emptySnapshot();
  const iso = now.toISOString();
  const nowMs = now.getTime();

  // Kp: 3-hourly from 24 h ago to 72 h ahead.
  const startKp = Math.floor((nowMs - 24 * HOUR_MS) / (3 * HOUR_MS)) * 3 * HOUR_MS;
  const timeline: KpPoint[] = [];
  for (let t = startKp; t < nowMs + 72 * HOUR_MS; t += 3 * HOUR_MS) {
    const kind = t + 3 * HOUR_MS <= nowMs ? "observed" : t <= nowMs ? "estimated" : "predicted";
    timeline.push({ time: new Date(t).toISOString(), kp: demoKp(t + 1.5 * HOUR_MS, nowMs), kind });
  }
  const kpNow = demoKp(nowMs, nowMs);

  // OVATION-like oval: brightest on the night side, centred just poleward of the edge.
  const values = new Uint8Array(OVATION_WIDTH * OVATION_HEIGHT);
  const utcHours = now.getUTCHours() + now.getUTCMinutes() / 60;
  const midnightLon = ((12 - utcHours) * 15 + 180 + 360) % 360;
  const centre = ovalEdgeLatitude(kpNow) + 3.5;
  for (let lat = -90; lat <= 90; lat++) {
    for (let lon = 0; lon < 360; lon++) {
      const mlat = Math.abs(geomagneticLatitude(lat, lon > 180 ? lon - 360 : lon));
      const night = 0.45 + 0.55 * Math.cos(((lon - midnightLon) * Math.PI) / 180);
      const band = Math.exp(-(((mlat - centre) / 3.2) ** 2));
      const p = 22 * (kpNow / 5) * night * band + 4 * Math.exp(-(((mlat - centre - 6) / 4) ** 2));
      values[(lat + 90) * OVATION_WIDTH + lon] = Math.max(0, Math.min(100, Math.round(p)));
    }
  }
  snap.ovation = { forecastTime: new Date(nowMs + 30 * 60_000).toISOString(), observationTime: iso, grid: encodeGrid(values) };

  // Solar wind: last 3 hours, Bz turning southward.
  const wind: SolarWindSample[] = [];
  const base = Math.floor(nowMs / 60_000) * 60_000;
  for (let m = 179; m >= 0; m--) {
    const t = base - m * 60_000;
    const x = (180 - m) / 180;
    wind.push({
      time: new Date(t).toISOString(),
      bz: Math.round((2 - 9 * x + 1.5 * Math.sin(m / 7)) * 10) / 10,
      bt: Math.round((6 + 5 * x) * 10) / 10,
      speed: Math.round(480 + 140 * x + 12 * Math.sin(m / 11)),
      density: Math.round((4 + 6 * x) * 10) / 10,
      source: "DSCOVR",
    });
  }

  snap.kp = { timeline, latest1m: { time: iso, kp: kpNow } };
  snap.solarWind = wind;
  snap.updatedAt = iso;
  for (const s of Object.values(snap.sources)) {
    s.ok = true;
    s.lastSuccess = iso;
  }
  return snap;
}

/** Deterministic, smoothly varying cloud cover for a location. */
export function demoClouds(lat: number, lon: number, now = new Date()): CloudForecast {
  const start = floorToHour(now).getTime() - 2 * HOUR_MS;
  const seed = Math.sin(lat * 12.9898 + lon * 78.233) * 43758.5453;
  const phase = seed - Math.floor(seed);
  const hours = [];
  for (let i = 0; i < 96; i++) {
    const t = start + i * HOUR_MS;
    const v = 45 + 40 * Math.sin(i / 7 + phase * 6.28) + 18 * Math.sin(i / 2.3 + phase * 3);
    hours.push({ time: new Date(t).toISOString(), cloudCover: Math.round(Math.max(0, Math.min(100, v))) });
  }
  return { provider: "demo", updatedAt: now.toISOString(), hours };
}

/** A plausible global cloud field: bands and swirls that drift with time. */
export function demoCloudGrid(now = new Date()): CloudGridV1 {
  const out = new Uint8Array(360 * 181);
  const t = now.getTime() / (6 * HOUR_MS);
  for (let la = -90; la <= 90; la++) {
    for (let lo = 0; lo < 360; lo++) {
      const x = (lo * Math.PI) / 180;
      const y = (la * Math.PI) / 180;
      // Storm tracks near ±50°, the tropical belt, and some texture.
      const tracks = Math.exp(-(((Math.abs(la) - 52) / 12) ** 2)) * (0.6 + 0.4 * Math.sin(3 * x + t + la / 9));
      const itcz = Math.exp(-(((la - 5) / 6) ** 2)) * (0.5 + 0.5 * Math.sin(5 * x - t));
      const noise = 0.5 + 0.25 * Math.sin(7 * x + 4 * y + t) + 0.25 * Math.sin(11 * x - 6 * y - 1.3 * t);
      const v = 100 * Math.min(1, 0.85 * tracks + 0.7 * itcz + 0.35 * noise - 0.15);
      out[(la + 90) * 360 + lo] = Math.max(0, Math.min(100, Math.round(v)));
    }
  }
  let s = "";
  for (let i = 0; i < out.length; i += 0x8000) s += String.fromCharCode(...out.subarray(i, i + 0x8000));
  const validTime = new Date(Math.floor(now.getTime() / (3 * HOUR_MS)) * 3 * HOUR_MS).toISOString();
  return { version: 1, validTime, runTime: validTime, width: 360, height: 181, grid: btoa(s), source: "Sample data" };
}
