import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import { defaultFetcher, type CloudGridV1, type Snapshot } from "@aurora/core";
import { createApp } from "../api/app.js";
import { loadConfig } from "../config.js";
import { loadClouds, loadSnapshot } from "../ingest.js";
import { log } from "../lib/log.js";
import { MetNoProvider } from "../sources/metno.js";
import { S3BlobStore } from "../storage/blob.js";
import { DynamoCache, MemoryCache, TieredCache } from "../storage/cache.js";

const config = loadConfig();
const store = new S3BlobStore(config.bucket!);
const cache = new TieredCache(new MemoryCache(), new DynamoCache(config.table!));
const weather = new MetNoProvider(defaultFetcher, cache, { baseUrl: config.metnoBaseUrl, userAgent: config.userAgent });

// The snapshot changes every 5 minutes; keep it in memory for a minute per container.
let snap: { at: number; value: Snapshot | null } | null = null;
async function snapshot(): Promise<Snapshot | null> {
  if (snap && Date.now() - snap.at < 60_000) return snap.value;
  snap = { at: Date.now(), value: await loadSnapshot(store) };
  return snap.value;
}

// The cloud field changes every few hours; re-read it at most every 5 minutes.
let cld: { at: number; value: CloudGridV1 | null } | null = null;
async function clouds(): Promise<CloudGridV1 | null> {
  if (cld && Date.now() - cld.at < 5 * 60_000) return cld.value;
  cld = { at: Date.now(), value: await loadClouds(store) };
  return cld.value;
}

const app = createApp({ snapshot, weather, clouds });

export async function handler(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  try {
    const res = await app({
      method: event.requestContext.http.method,
      path: event.rawPath,
      query: (event.queryStringParameters ?? {}) as Record<string, string | undefined>,
    });
    return { statusCode: res.status, headers: res.headers, body: res.body };
  } catch (err) {
    log("error", "request_failed", { path: event.rawPath, error: (err as Error).message });
    return { statusCode: 500, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ error: { code: "internal", message: "Something went wrong" } }) };
  }
}
