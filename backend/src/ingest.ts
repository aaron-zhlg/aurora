import type { Config } from "./config.js";
import { fetchJson, type Fetcher } from "./lib/http.js";
import { log } from "./lib/log.js";
import { KP_PATHS, mergeKp, parseKp1m, parseKpTable, type KpPoint } from "./sources/noaa/kp.js";
import { OVATION_PATH, parseOvation } from "./sources/noaa/ovation.js";
import { parseRtsw, RTSW_PATHS } from "./sources/noaa/rtsw.js";
import type { BlobStore } from "./storage/blob.js";
import {
  emptySnapshot,
  encodeGrid,
  SNAPSHOT_KEY,
  type Snapshot,
  type SourceName,
} from "./snapshot.js";

export async function loadSnapshot(store: BlobStore): Promise<Snapshot | null> {
  const raw = await store.get(SNAPSHOT_KEY);
  return raw ? (JSON.parse(raw) as Snapshot) : null;
}

/**
 * Fetch every NOAA source, normalise, and write a new snapshot.
 *
 * Each source fails independently: if one breaks (outage, or another format
 * change like SCN 26-21), its last good data is kept, its status records the
 * error, and a `source_failed` log event is emitted for alarming.
 */
export async function runIngest(deps: {
  config: Config;
  fetcher: Fetcher;
  store: BlobStore;
  now?: () => Date;
}): Promise<Snapshot> {
  const { config, fetcher, store } = deps;
  const now = (deps.now ?? (() => new Date()))().toISOString();
  const prev = (await loadSnapshot(store)) ?? emptySnapshot();
  const next: Snapshot = structuredClone(prev);
  next.updatedAt = now;

  const get = (path: string) =>
    fetchJson(fetcher, config.noaaBaseUrl + path, { userAgent: config.userAgent });

  async function attempt<T>(source: SourceName, task: () => Promise<T>): Promise<T | undefined> {
    try {
      const value = await task();
      next.sources[source] = { ok: true, lastSuccess: now };
      return value;
    } catch (err) {
      const message = (err as Error).message.slice(0, 300);
      next.sources[source] = { ...prev.sources[source], ok: false, error: message };
      log("error", "source_failed", { source, error: message });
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
    attempt("kpForecast", async () => nonEmpty(parseKpTable(await get(KP_PATHS.forecast), "predicted"), "Kp forecast")),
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
    // Keep 3 days of history plus the forecast.
    const cutoff = Date.parse(now) - 3 * 24 * 3_600_000;
    next.kp.timeline = merged.filter((p) => Date.parse(p.time) >= cutoff);
  }
  if (kp1m) next.kp.latest1m = kp1m;
  if (solarWind) next.solarWind = solarWind;

  await store.put(SNAPSHOT_KEY, JSON.stringify(next));
  log("info", "ingest_complete", {
    sources: Object.fromEntries(Object.entries(next.sources).map(([k, v]) => [k, v.ok])),
  });
  return next;
}
