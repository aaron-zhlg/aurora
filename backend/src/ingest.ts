import { collectSnapshot, fetchGfsClouds, type CloudGridV1, type Fetcher, type Snapshot } from "@aurora/core";
import type { Config } from "./config.js";
import { log } from "./lib/log.js";
import type { BlobStore } from "./storage/blob.js";

export const SNAPSHOT_KEY = "space-weather/latest.json";
export const CLOUDS_KEY = "weather/clouds.json";
/** GFS steps are 3-hourly; checking twice an hour picks up new runs promptly. */
const CLOUDS_REFRESH_MS = 30 * 60_000;

type StoredClouds = CloudGridV1 & { fetchedAt: string };

export async function loadClouds(store: BlobStore): Promise<StoredClouds | null> {
  const raw = await store.get(CLOUDS_KEY);
  return raw ? (JSON.parse(raw) as StoredClouds) : null;
}

/** Refresh the global cloud field when it's due. Failures keep the last good field. */
export async function runCloudIngest(deps: { fetcher: Fetcher; store: BlobStore; now?: Date }): Promise<void> {
  const now = deps.now ?? new Date();
  const previous = await loadClouds(deps.store);
  if (previous && now.getTime() - Date.parse(previous.fetchedAt) < CLOUDS_REFRESH_MS) return;
  try {
    const clouds = await fetchGfsClouds(deps.fetcher, now);
    await deps.store.put(CLOUDS_KEY, JSON.stringify({ ...clouds, fetchedAt: now.toISOString() } satisfies StoredClouds));
    log("info", "clouds_updated", { validTime: clouds.validTime, runTime: clouds.runTime });
  } catch (err) {
    log("error", "source_failed", { source: "gfsClouds", error: (err as Error).message });
  }
}

export async function loadSnapshot(store: BlobStore): Promise<Snapshot | null> {
  const raw = await store.get(SNAPSHOT_KEY);
  return raw ? (JSON.parse(raw) as Snapshot) : null;
}

/**
 * Fetch every NOAA source and write a new snapshot. A source that fails keeps its
 * last good data and emits a `source_failed` log event (alarmed in CloudWatch), so
 * an upstream format change is noticed before users notice.
 */
export async function runIngest(deps: { config: Config; fetcher: Fetcher; store: BlobStore; now?: Date }): Promise<Snapshot> {
  const snapshot = await collectSnapshot({
    fetcher: deps.fetcher,
    baseUrl: deps.config.noaaBaseUrl,
    userAgent: deps.config.userAgent,
    previous: await loadSnapshot(deps.store),
    now: deps.now,
    onSourceError: (source, error) => log("error", "source_failed", { source, error }),
  });
  await deps.store.put(SNAPSHOT_KEY, JSON.stringify(snapshot));
  await runCloudIngest({ fetcher: deps.fetcher, store: deps.store, now: deps.now });
  log("info", "ingest_complete", {
    sources: Object.fromEntries(Object.entries(snapshot.sources).map(([k, v]) => [k, v.ok])),
  });
  return snapshot;
}
