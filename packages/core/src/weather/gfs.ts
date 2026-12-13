import type { Fetcher } from "../lib/http.js";
import { decodeGrib2 } from "./grib2.js";

/**
 * Global total cloud cover from NOAA's GFS, via NOAA Open Data on AWS (public, no
 * key). Each 1° field is ~70 KB: we read the .idx to find it, then fetch just its
 * byte range. Unlike infrared satellite imagery this is a cloud fraction, so cold
 * snow and ice aren't mistaken for cloud, and it covers the poles.
 */
export const GFS_BASE = "https://noaa-gfs-bdp-pds.s3.amazonaws.com";

/** Cloud cover on our usual 1° grid: index = (lat + 90) * 360 + lon, lon 0..359. */
export interface CloudGridV1 {
  version: 1;
  /** When the field is valid (ISO, UTC). */
  validTime: string;
  /** The GFS run it comes from (ISO, UTC). */
  runTime: string;
  width: 360;
  height: 181;
  /** base64 Uint8, 0–100 % cloud. */
  grid: string;
  source: string;
}

const HOUR = 3_600_000;
const pad = (n: number, w = 2) => String(n).padStart(w, "0");

function runPaths(run: Date, fh: number) {
  const day = `${run.getUTCFullYear()}${pad(run.getUTCMonth() + 1)}${pad(run.getUTCDate())}`;
  const cyc = pad(run.getUTCHours());
  const file = `${GFS_BASE}/gfs.${day}/${cyc}/atmos/gfs.t${cyc}z.pgrb2.1p00.f${pad(fh, 3)}`;
  return { file, idx: `${file}.idx` };
}

/** Byte range of the instantaneous total cloud cover in a GFS .idx listing. */
export function findCloudRange(idx: string, fh: number): { start: number; end: number | null } | null {
  const lines = idx.trim().split("\n");
  const want = fh === 0 ? "anl" : `${fh} hour fcst`;
  for (let i = 0; i < lines.length; i++) {
    const f = lines[i]!.split(":");
    if (f[3] === "TCDC" && f[4] === "entire atmosphere" && f[5] === want) {
      const next = lines[i + 1]?.split(":")[1];
      return { start: Number(f[1]), end: next ? Number(next) - 1 : null };
    }
  }
  return null;
}

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** GFS rows run north→south from lon 0; ours run south→north. */
export function toCloudGrid(field: ReturnType<typeof decodeGrib2>): Uint8Array {
  if (field.ni !== 360 || field.nj !== 181 || field.di !== 1 || field.lon1 !== 0 || field.scanMode !== 0 || field.lat1 !== 90) {
    throw new Error(`Unexpected GFS grid ${field.ni}×${field.nj} from ${field.lat1},${field.lon1}`);
  }
  const out = new Uint8Array(360 * 181);
  for (let j = 0; j < 181; j++) {
    const lat = 90 - j;
    for (let i = 0; i < 360; i++) out[(lat + 90) * 360 + i] = Math.max(0, Math.min(100, Math.round(field.values[j * 360 + i]!)));
  }
  return out;
}

/**
 * The cloud field nearest to `now`: from the newest published run (runs appear
 * ~4 h after 00/06/12/18 UTC), at the nearest 3-hour step.
 */
export async function fetchGfsClouds(fetcher: Fetcher, now = new Date()): Promise<CloudGridV1> {
  const latest = Math.floor(now.getTime() / (6 * HOUR)) * 6 * HOUR;
  for (let back = 0; back <= 3; back++) {
    const run = new Date(latest - back * 6 * HOUR);
    const fh = Math.min(48, Math.max(0, Math.round((now.getTime() - run.getTime()) / (3 * HOUR)) * 3));
    const paths = runPaths(run, fh);
    const idxRes = await fetcher(paths.idx, { signal: AbortSignal.timeout(10_000) });
    if (idxRes.status === 404 || idxRes.status === 403) continue; // not published yet
    if (!idxRes.ok) throw new Error(`GFS index: HTTP ${idxRes.status}`);
    const range = findCloudRange(await idxRes.text(), fh);
    if (!range) throw new Error(`GFS index has no total cloud cover for f${fh}`);
    const res = await fetcher(paths.file, {
      headers: { Range: `bytes=${range.start}-${range.end ?? ""}` },
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status !== 206 && !res.ok) throw new Error(`GFS data: HTTP ${res.status}`);
    const field = decodeGrib2(new Uint8Array(await res.arrayBuffer()));
    return {
      version: 1,
      validTime: new Date(run.getTime() + fh * HOUR).toISOString(),
      runTime: run.toISOString(),
      width: 360,
      height: 181,
      grid: toBase64(toCloudGrid(field)),
      source: "NOAA GFS",
    };
  }
  throw new Error("No recent GFS run is available");
}
