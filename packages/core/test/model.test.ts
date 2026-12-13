import { describe, expect, it } from "vitest";
import { demoClouds, demoSnapshot } from "../src/demo.js";
import { activityFromKp, kpNeeded } from "../src/model/activity.js";
import { buildForecast, clarityFromClouds } from "../src/model/forecast.js";
import { skyAt, sunDarkness } from "../src/astro/sky.js";

const TROMSO = { lat: 69.65, lon: 18.96 };
const BEIJING = { lat: 39.9, lon: 116.4 };

describe("activity", () => {
  it("rises with Kp and with geomagnetic latitude", () => {
    expect(activityFromKp(5, TROMSO.lat, TROMSO.lon)).toBeGreaterThan(activityFromKp(2, TROMSO.lat, TROMSO.lon));
    expect(activityFromKp(5, TROMSO.lat, TROMSO.lon)).toBeGreaterThan(0.9);
    expect(activityFromKp(9, BEIJING.lat, BEIJING.lon)).toBeLessThan(0.1);
  });

  it("knows which Kp a place needs", () => {
    expect(kpNeeded(TROMSO.lat, TROMSO.lon)).toBeLessThan(0);
    expect(kpNeeded(55.95, -3.19)).toBeGreaterThanOrEqual(3.5); // Edinburgh
    expect(kpNeeded(BEIJING.lat, BEIJING.lon)).toBeGreaterThan(9);
  });
});

describe("sky", () => {
  it("is dark at Tromsø midnight in December and bright at Beijing noon", () => {
    const night = skyAt(new Date("2026-12-13T23:00:00Z"), TROMSO.lat, TROMSO.lon);
    expect(night.sunAltitude).toBeLessThan(-30);
    expect(night.darkness).toBeGreaterThan(0.6);
    const noon = skyAt(new Date("2026-06-21T04:00:00Z"), BEIJING.lat, BEIJING.lon);
    expect(noon.sunAltitude).toBeGreaterThan(60);
    expect(noon.darkness).toBe(0);
  });

  it("ramps darkness through twilight", () => {
    expect(sunDarkness(0)).toBe(0);
    expect(sunDarkness(-10)).toBeCloseTo(0.6);
    expect(sunDarkness(-20)).toBe(1);
  });

  it("penalises cloud steeply", () => {
    expect(clarityFromClouds(0)).toBe(1);
    expect(clarityFromClouds(100)).toBe(0);
    expect(clarityFromClouds(50)).toBeLessThan(0.45);
  });
});

describe("buildForecast", () => {
  const now = new Date("2026-12-13T15:00:00Z");
  const snapshot = demoSnapshot(now);

  it("gives Tromsø a good night and Beijing a quiet one in a moderate storm", () => {
    const t = buildForecast({ ...TROMSO, snapshot, clouds: null, now, timezone: "Europe/Oslo" });
    const b = buildForecast({ ...BEIJING, snapshot, clouds: null, now, timezone: "Asia/Shanghai" });
    expect(t.verdict.score).toBeGreaterThan(b.verdict.score);
    expect(b.verdict.level).toBe("unlikely");
    expect(b.verdict.limitingFactor).toBe("activity");
    // Beijing is the reason, not a quiet sky: say so.
    expect(b.verdict.headline).toBe("Out of reach tonight");
    expect(b.verdict.detail).toMatch(/only in an extreme storm/);
  });

  it("covers 72 hours and up to three nights, and blames clouds when it's overcast", () => {
    const overcast = { provider: "test", updatedAt: now.toISOString(), hours: demoClouds(0, 0, now).hours.map((h) => ({ ...h, cloudCover: 100 })) };
    const f = buildForecast({ ...TROMSO, snapshot, clouds: overcast, now });
    expect(f.hourly).toHaveLength(72);
    expect(f.nights.length).toBeGreaterThanOrEqual(2);
    expect(f.verdict.level).toBe("unlikely");
    expect(f.verdict.limitingFactor).toBe("clouds");
    expect(f.verdict.headline).toBe("Clouds in the way");
  });

  it("reports no darkness during the midnight sun", () => {
    const summer = new Date("2026-06-21T12:00:00Z");
    const f = buildForecast({ ...TROMSO, snapshot: demoSnapshot(summer), clouds: null, now: summer });
    expect(f.verdict.level).toBe("no_darkness");
    expect(f.nights).toHaveLength(0);
  });

  it("never echoes precise coordinates", () => {
    const f = buildForecast({ lat: 69.651234, lon: 18.955678, snapshot, clouds: null, now });
    expect(f.location).toMatchObject({ lat: 69.65, lon: 18.96 });
  });
});
