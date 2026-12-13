import { demoClouds, demoSnapshot, type CloudForecast, type ForecastV1, type WeatherProvider } from "@aurora/core";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/api/app.js";
import { minCacheSeconds, MetNoProvider } from "../src/sources/metno.js";
import { MemoryCache } from "../src/storage/cache.js";

const now = new Date("2026-12-13T15:00:00Z");
const calls: string[] = [];
const weather: WeatherProvider = {
  name: "test",
  async cloudForecast(lat, lon) {
    calls.push(`${lat},${lon}`);
    return demoClouds(lat, lon, now);
  },
};
const app = createApp({ snapshot: async () => demoSnapshot(now), weather, now: () => now });
const get = (path: string, query: Record<string, string> = {}) => app({ method: "GET", path, query });

describe("API", () => {
  it("returns a forecast with the place's time zone, rounding coordinates", async () => {
    const res = await get("/v1/forecast", { lat: "69.651234", lon: "18.955678" });
    expect(res.status).toBe(200);
    const body = JSON.parse(res.body) as ForecastV1;
    expect(body.location).toMatchObject({ lat: 69.65, lon: 18.96, timezone: "Europe/Oslo" });
    expect(body.hourly).toHaveLength(72);
    expect(res.headers["Cache-Control"]).toContain("max-age");
    expect(calls.at(-1)).toBe("69.65,18.96");
  });

  it("rejects bad coordinates", async () => {
    expect((await get("/v1/forecast", { lat: "91", lon: "0" })).status).toBe(400);
    expect((await get("/v1/forecast")).status).toBe(400);
  });

  it("summarises several places at once", async () => {
    const res = await get("/v1/places", { at: "69.65,18.96;52.97,122.54" });
    const body = JSON.parse(res.body) as { places: { score: number; timezone: string }[] };
    expect(body.places).toHaveLength(2);
    expect(body.places[1]!.timezone).toBe("Asia/Shanghai");
    expect((await get("/v1/places", { at: Array(13).fill("1,1").join(";") })).status).toBe(400);
  });

  it("serves the ovation grid and 404s unknown paths", async () => {
    const ov = JSON.parse((await get("/v1/ovation")).body);
    expect(ov.width).toBe(360);
    expect(typeof ov.grid).toBe("string");
    expect((await get("/v1/nope")).status).toBe(404);
  });

  it("says it is warming up before the first ingest", async () => {
    const cold = createApp({ snapshot: async () => null, weather });
    expect((await cold({ method: "GET", path: "/v1/forecast", query: { lat: "1", lon: "1" } })).status).toBe(503);
  });
});

describe("MET Norway provider", () => {
  const body = {
    properties: {
      meta: { updated_at: "2026-12-13T14:00:00Z" },
      timeseries: [{ time: "2026-12-13T15:00:00Z", data: { instant: { details: { cloud_area_fraction: 12.5 } } } }],
    },
  };

  it("identifies itself, caches per cell and re-validates with If-Modified-Since", async () => {
    const seen: RequestInit[] = [];
    let t = now.getTime();
    const fetcher = async (_url: string, init?: RequestInit) => {
      seen.push(init!);
      return seen.length === 1
        ? new Response(JSON.stringify(body), { status: 200, headers: { "last-modified": "Sat, 13 Dec 2026 14:00:00 GMT" } })
        : new Response(null, { status: 304 });
    };
    const p = new MetNoProvider(fetcher, new MemoryCache(), { baseUrl: "https://example", userAgent: "aurora-test/1 test@example.com", now: () => new Date(t) });
    const a: CloudForecast = await p.cloudForecast(69.651, 18.955);
    expect(a.hours[0]).toEqual({ time: "2026-12-13T15:00:00.000Z", cloudCover: 13 });
    await p.cloudForecast(69.68, 18.96); // same ~11 km cell, still fresh
    expect(seen).toHaveLength(1);
    expect((seen[0]!.headers as Record<string, string>)["User-Agent"]).toBe("aurora-test/1 test@example.com");

    t += minCacheSeconds(69.65, 18.96) * 1000 + 1;
    const b = await p.cloudForecast(69.7, 18.96);
    expect(seen).toHaveLength(2);
    expect((seen[1]!.headers as Record<string, string>)["If-Modified-Since"]).toBe("Sat, 13 Dec 2026 14:00:00 GMT");
    expect(b.hours).toEqual(a.hours);
  });
});
