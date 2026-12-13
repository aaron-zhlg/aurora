import { fetchJson, type Fetcher } from "../lib/http.js";
import { emptySnapshot, encodeGrid, type Snapshot, type SourceName } from "../snapshot.js";
import { KP_PATHS, mergeKp, parseKp1m, parseKpTable, type KpPoint } from "./kp.js";
import { OVATION_PATH, parseOvation } from "./ovation.js";
import { parseRtsw, RTSW_PATHS } from "./rtsw.js";

export const NOAA_BASE_URL = "https://services.swpc.noaa.gov";

export interface CollectOptions {
  fetcher: Fetcher;
  baseUrl?: string;
  userAgent?: string;
  /** Previous snapshot: a source that fails keeps its last good data. */
  previous?: Snapshot | null;
  now?: Date;
  onSourceError?: (source: SourceName, message: string) => void;
}

/**
 * Fetch every NOAA source and build a snapshot. Sources fail independently: if one
 * breaks (an outage, or a format change like NWS SCN 26-21), its last good data is
 * kept and its status records the error.
 */
export async function collectSnapshot(opts: CollectOptions): Promise<Snapshot> {
  const base = opts.baseUrl ?? NOAA_BASE_URL;
  const now = (opts.now ?? new Date()).toISOString();
  const prev = opts.previous ?? emptySnapshot();
  const next: Snapshot = structuredClone(prev);
  next.updatedAt = now;

  const get = (path: string) => fetchJson(opts.fetcher, base + path, { userAgent: opts.userAgent });

  async function attempt<T>(source: SourceName, task: () => Promise<T>): Promise<T | undefined> {
    try {
      const value = await task();
      next.sources[source] = { ok: true, lastSuccess: now };
      return value;
    } catch (err) {
      const message = (err as Error).message.slice(0, 300);
      next.sources[source] = { ...prev.sources[source], ok: false, error: message };
      opts.onSourceError?.(source, message);
      return undefined;
    }
  }

  const nonEmpty = <T>(items: T[], what: string): T[] => {
    if (items.length === 0) throw new Error(`No usable ${what} rows (format change?)`);
    return items;
  };

  const [ovation, kpObserved, kpForecast, kp1m, solarWind] = await Promise.all([
    attempt("ovation", async () => parseOvation(await get(OVATION_PATH))),
    attempt("kpObserved", async () => nonEmpty(parseKpTable(await get(KP_PATHS.observed), "observed"), "Kp")),
    attempt("kpForecast", async () =>
      nonEmpty(parseKpTable(await get(KP_PATHS.forecast), "predicted"), "Kp forecast"),
    ),
    attempt("kp1m", async () => {
      const v = parseKp1m(await get(KP_PATHS.estimated1m));
      if (!v) throw new Error("No usable 1-minute Kp rows (format change?)");
      return v;
    }),
    attempt("solarWind", async () => {
      const [mag, wind] = await Promise.all([get(RTSW_PATHS.mag), get(RTSW_PATHS.wind)]);
      return nonEmpty(parseRtsw(mag, wind), "solar wind");
    }),
  ]);

  if (ovation) {
    next.ovation = {
      forecastTime: ovation.forecastTime,
      observationTime: ovation.observationTime,
      grid: encodeGrid(ovation.values),
    };
  }
  if (kpObserved || kpForecast) {
    const prevObserved = prev.kp.timeline.filter((p) => p.kind !== "predicted");
    const prevPredicted = prev.kp.timeline.filter((p) => p.kind === "predicted");
    const merged: KpPoint[] = mergeKp(kpObserved ?? prevObserved, kpForecast ?? prevPredicted);
    const cutoff = Date.parse(now) - 3 * 24 * 3_600_000;
    next.kp.timeline = merged.filter((p) => Date.parse(p.time) >= cutoff);
  }
  if (kp1m) next.kp.latest1m = kp1m;
  if (solarWind) next.solarWind = solarWind;
  return next;
}
