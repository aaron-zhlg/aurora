import { defaultFetcher } from "@aurora/core";
import { loadConfig } from "../config.js";
import { runIngest } from "../ingest.js";
import { S3BlobStore } from "../storage/blob.js";

const config = loadConfig();
const store = new S3BlobStore(config.bucket!);

/** Scheduled every 5 minutes by EventBridge. */
export async function handler(): Promise<{ ok: boolean }> {
  const snapshot = await runIngest({ config, fetcher: defaultFetcher, store });
  return { ok: Object.values(snapshot.sources).some((s) => s.ok) };
}
