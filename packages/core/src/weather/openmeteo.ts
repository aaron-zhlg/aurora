import { z } from "zod";
import { fetchJson, type Fetcher } from "../lib/http.js";
import type { CloudForecast, CloudHour } from "./types.js";

/**
 * Open-Meteo forecast API. The free tier is non-commercial only: used by the web
 * app's direct mode and local development. Production goes through the backend
 * (MET Norway).
 */
const schema = z.object({
  timezone: z.string().optional(),
  hourly: z.object({
    time: z.array(z.union([z.number(), z.string()])),
    cloud_cover: z.array(z.number().nullable()),
  }),
});

export function openMeteoUrl(lat: number, lon: number): string {
  return (
    "https://api.open-meteo.com/v1/forecast" +
    `?latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}` +
    "&hourly=cloud_cover&forecast_days=4&past_hours=2&timezone=auto&timeformat=unixtime"
  );
}

export function parseOpenMeteo(json: unknown): CloudHour[] {
  const data = schema.parse(json);
  const hours: CloudHour[] = [];
  data.hourly.time.forEach((t, i) => {
    const c = data.hourly.cloud_cover[i];
    if (c === null || c === undefined) return;
    const ms = typeof t === "number" ? t * 1000 : Date.parse(t.endsWith("Z") ? t : t + "Z");
    if (Number.isNaN(ms)) return;
    hours.push({ time: new Date(ms).toISOString(), cloudCover: Math.round(c) });
  });
  return hours;
}

export async function fetchOpenMeteoClouds(fetcher: Fetcher, lat: number, lon: number): Promise<CloudForecast> {
  const json = await fetchJson(fetcher, openMeteoUrl(lat, lon));
  const timezone = (json as { timezone?: unknown }).timezone;
  return {
    provider: "open-meteo",
    updatedAt: new Date().toISOString(),
    hours: parseOpenMeteo(json),
    ...(typeof timezone === "string" && timezone !== "GMT" ? { timezone } : {}),
  };
}
