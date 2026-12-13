import { createServer } from "node:http";
import { defaultFetcher, demoCloudGrid, demoClouds, demoSnapshot, type Snapshot, type WeatherProvider } from "@aurora/core";
import { createApp } from "../api/app.js";
import { loadConfig } from "../config.js";
import { loadClouds, loadSnapshot, runIngest } from "../ingest.js";
import { log } from "../lib/log.js";
import { MetNoProvider } from "../sources/metno.js";
import { FileBlobStore } from "../storage/blob.js";
import { MemoryCache } from "../storage/cache.js";

/**
 * Local server: same routes as Lambda. Ingests NOAA on start and every 5 minutes
 * into ./.data. With DEMO=1 it serves generated sample data and needs no network.
 */
const config = loadConfig();
const port = Number(process.env.PORT ?? 8787);
const demo = process.env.DEMO === "1";
const store = new FileBlobStore(new URL("../../.data/", import.meta.url).pathname);

const weather: WeatherProvider = demo
  ? { name: "demo", cloudForecast: async (lat, lon) => demoClouds(lat, lon) }
  : new MetNoProvider(defaultFetcher, new MemoryCache(), { baseUrl: config.metnoBaseUrl, userAgent: config.userAgent });

async function snapshot(): Promise<Snapshot | null> {
  return demo ? demoSnapshot() : loadSnapshot(store);
}

if (!demo) {
  const ingest = () => runIngest({ config, fetcher: defaultFetcher, store }).catch((e) => log("error", "ingest_failed", { error: String(e) }));
  void ingest();
  setInterval(ingest, 5 * 60_000);
}

const app = createApp({ snapshot, weather, clouds: async () => (demo ? demoCloudGrid() : loadClouds(store)) });
createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  try {
    const out = await app({ method: req.method ?? "GET", path: url.pathname, query: Object.fromEntries(url.searchParams) });
    res.writeHead(out.status, out.headers).end(out.body);
  } catch (err) {
    log("error", "request_failed", { error: String(err) });
    res.writeHead(500).end();
  }
}).listen(port, () => log("info", "listening", { url: `http://localhost:${port}`, demo }));
