/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decodeGrib2, Grib2Error } from "../src/weather/grib2.js";
import { fetchGfsClouds, findCloudRange, toCloudGrid } from "../src/weather/gfs.js";

// A real GFS 1° total cloud cover analysis (run 2026-12-13 06Z, f000), ~70 KB.
const fixture = new Uint8Array(readFileSync(new URL("./fixtures/gfs-tcdc-f000.grib2", import.meta.url)));

describe("GRIB2", () => {
  it("decodes complex packing with second-order differencing, matching ecCodes", () => {
    const f = decodeGrib2(fixture);
    expect([f.ni, f.nj, f.lat1, f.lon1, f.di, f.dj, f.scanMode]).toEqual([360, 181, 90, 0, 1, 1, 0]);
    // Reference values from ecCodes for the same message (row 0 is 90°N).
    const at = (lat: number, lon: number) => f.values[(90 - lat) * 360 + lon]!;
    expect(at(90, 0)).toBeCloseTo(100, 3);
    expect(at(69, 19)).toBeCloseTo(16.6, 3);
    expect(at(-45, 169)).toBeCloseTo(86.3, 3);
    expect(at(45, 127)).toBeCloseTo(5, 3);
    const mean = f.values.reduce((a, b) => a + b, 0) / f.values.length;
    expect(mean).toBeCloseTo(68.653, 2);
  });

  it("rejects what it can't read", () => {
    expect(() => decodeGrib2(new Uint8Array(32))).toThrow(Grib2Error);
    expect(() => decodeGrib2(fixture.subarray(0, 2000))).toThrow(Grib2Error);
  });
});

describe("GFS clouds", () => {
  const idx = [
    "635:36500000:d=2026121306:TCDC:boundary layer cloud layer:3 hour fcst:",
    "636:36586643:d=2026121306:TCDC:entire atmosphere:3 hour fcst:",
    "637:36657912:d=2026121306:TCDC:entire atmosphere:0-3 hour ave fcst:",
  ].join("\n");

  it("finds the instantaneous total cloud cover, not the average", () => {
    expect(findCloudRange(idx, 3)).toEqual({ start: 36586643, end: 36657911 });
    expect(findCloudRange(idx, 6)).toBeNull();
    expect(findCloudRange("611:35175313:d=2026121306:TCDC:entire atmosphere:anl:", 0)).toEqual({ start: 35175313, end: null });
  });

  it("flips GFS rows into our south-to-north grid", () => {
    const g = toCloudGrid(decodeGrib2(fixture));
    expect(g[(69 + 90) * 360 + 19]).toBe(17);
    expect(g[(45 + 90) * 360 + 127]).toBe(5);
    expect(g[(-45 + 90) * 360 + 169]).toBe(86);
  });

  it("falls back to the previous run while the newest isn't published", async () => {
    const urls: string[] = [];
    const fetcher = async (url: string) => {
      urls.push(url);
      if (url.includes("t18z")) return new Response("", { status: 404 });
      if (url.endsWith(".idx")) return new Response("611:0:d=2026121312:TCDC:entire atmosphere:6 hour fcst:\n612:" + fixture.length + ":d=x:X:y:z:");
      return new Response(fixture, { status: 206 });
    };
    const c = await fetchGfsClouds(fetcher, new Date("2026-12-13T19:10:00Z"));
    expect(urls[0]).toContain("gfs.20261213/18/atmos/gfs.t18z.pgrb2.1p00.f000.idx");
    expect(urls[1]).toContain("gfs.20261213/12/atmos/gfs.t12z.pgrb2.1p00.f006.idx");
    expect(c.runTime).toBe("2026-12-13T12:00:00.000Z");
    expect(c.validTime).toBe("2026-12-13T18:00:00.000Z");
    expect(atob(c.grid).length).toBe(360 * 181);
  });
});
