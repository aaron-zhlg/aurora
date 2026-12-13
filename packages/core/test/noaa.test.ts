import { describe, expect, it } from "vitest";
import { kpAt, mergeKp, parseKp1m, parseKpTable } from "../src/noaa/kp.js";
import { ovationAt, parseOvation } from "../src/noaa/ovation.js";
import { l1ArrivalMinutes, parseRtsw } from "../src/noaa/rtsw.js";
import { parseLenientJson } from "../src/lib/http.js";

describe("Kp tables", () => {
  const legacy = [
    ["time_tag", "kp", "observed", "noaa_scale"],
    ["2026-12-12 21:00:00", "3.33", "observed", null],
    ["2026-12-13 00:00:00", "4.67", "estimated", null],
    ["2026-12-13 03:00:00", "5.00", "predicted", "G1"],
  ];
  const modern = [
    { time_tag: "2026-12-12T21:00:00", Kp: 3.33, observed: "observed" },
    { time_tag: "2026-12-13T00:00:00", Kp: 4.67, observed: "estimated" },
    { time_tag: "2026-12-13T03:00:00", Kp: 5, observed: "predicted" },
  ];

  it("parses the legacy array-of-arrays layout and the 2026 object layout the same way", () => {
    const a = parseKpTable(legacy, "predicted");
    const b = parseKpTable(modern, "predicted");
    expect(a).toEqual(b);
    expect(a.map((p) => p.kind)).toEqual(["observed", "estimated", "predicted"]);
    expect(a[0]).toEqual({ time: "2026-12-12T21:00:00.000Z", kp: 3.33, kind: "observed" });
  });

  it("drops missing-value sentinels", () => {
    const rows = [{ time_tag: "2026-12-13T00:00:00", kp: -9999 }, { time_tag: "2026-12-13T03:00:00", kp: null }];
    expect(parseKpTable(rows, "observed")).toEqual([]);
  });

  it("prefers observed over predicted for the same period, and finds the period for a time", () => {
    const merged = mergeKp(
      [{ time: "2026-12-13T00:00:00.000Z", kp: 4, kind: "observed" }],
      [{ time: "2026-12-13T00:00:00.000Z", kp: 6, kind: "predicted" }, { time: "2026-12-13T03:00:00.000Z", kp: 5, kind: "predicted" }],
    );
    expect(merged.map((p) => p.kp)).toEqual([4, 5]);
    expect(kpAt(merged, new Date("2026-12-13T04:30:00Z"))?.kp).toBe(5);
    expect(kpAt(merged, new Date("2026-12-14T00:00:00Z"))).toBeNull();
  });

  it("reads the latest 1-minute estimated Kp", () => {
    const rows = [
      { time_tag: "2026-12-13T10:00:00", kp_index: 4, estimated_kp: 4.33 },
      { time_tag: "2026-12-13T10:01:00", kp_index: 4, estimated_kp: 4.67 },
    ];
    expect(parseKp1m(rows)).toEqual({ time: "2026-12-13T10:01:00.000Z", kp: 4.67 });
  });
});

describe("OVATION", () => {
  it("builds the 360×181 grid and wraps longitude", () => {
    const coordinates: number[][] = [];
    for (let lon = 0; lon < 360; lon++) for (let lat = -90; lat <= 90; lat++) coordinates.push([lon, lat, lat === 68 && lon === 19 ? 42 : 0]);
    const g = parseOvation({ "Forecast Time": "2026-12-13T11:05:00Z", "Observation Time": "2026-12-13T10:35:00Z", coordinates });
    expect(g.forecastTime).toBe("2026-12-13T11:05:00.000Z");
    expect(ovationAt(g.values, 68, 19)).toBe(42);
    expect(ovationAt(g.values, 68, 19 - 360)).toBe(42);
    expect(ovationAt(g.values, 67, 19)).toBe(0);
    // Equatorial noise in the feed is dropped.
    const noisy = parseOvation({ "Forecast Time": "2026-12-13T11:05:00Z", coordinates: [...coordinates, [100, 0, 3], [100, -19, 2], [100, 21, 2]] });
    expect(ovationAt(noisy.values, 0, 100)).toBe(0);
    expect(ovationAt(noisy.values, -19, 100)).toBe(0);
    expect(ovationAt(noisy.values, 21, 100)).toBe(2);
  });

  it("rejects a response that lost its grid (format change)", () => {
    expect(() => parseOvation({ "Forecast Time": "2026-12-13T11:05:00Z", coordinates: [] })).toThrow();
  });
});

describe("RTSW solar wind", () => {
  const mag = [
    { time_tag: "2026-12-13T10:02:00", active: true, source: "DSCOVR", bt: 9, bz_gsm: -7.5 },
    { time_tag: "2026-12-13T10:02:00", active: false, source: "ACE", bt: 1, bz_gsm: 4 },
    { time_tag: "2026-12-13T10:01:00", active: true, source: "DSCOVR", bt: 8, bz_gsm: -9999 },
  ];
  const wind = [
    { time_tag: "2026-12-13T10:02:00", active: true, source: "DSCOVR", proton_speed: 610, proton_density: 7 },
    { time_tag: "2026-12-13T10:02:00", active: false, source: "ACE", proton_speed: 300, proton_density: 1 },
  ];

  it("keeps only the active spacecraft, joins by minute and treats -9999 as missing", () => {
    const s = parseRtsw(mag, wind);
    expect(s).toHaveLength(2);
    expect(s[1]).toEqual({ time: "2026-12-13T10:02:00.000Z", bz: -7.5, bt: 9, speed: 610, density: 7, source: "DSCOVR" });
    expect(s[0]!.bz).toBeNull();
  });

  it("estimates L1-to-Earth travel time", () => {
    expect(l1ArrivalMinutes(500)).toBe(50);
    expect(l1ArrivalMinutes(null)).toBeNull();
  });
});

describe("lenient JSON", () => {
  it("strips the trailing NUL bytes NOAA sometimes appends", () => {
    expect(parseLenientJson('[1,2]\u0000\u0000')).toEqual([1, 2]);
  });
});
