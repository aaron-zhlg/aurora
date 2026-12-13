import { collectSnapshot, type Fetcher, type Snapshot } from "@aurora/core";
import type { Config } from "./config.js";
import { log } from "./lib/log.js";
import type { BlobStore } from "./storage/blob.js";

export const SNAPSHOT_KEY = "space-weather/latest.json";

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
  log("info", "ingest_complete", {
    sources: Object.fromEntries(Object.entries(snapshot.sources).map(([k, v]) => [k, v.ok])),
  });
  return snapshot;
}
