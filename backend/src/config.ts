/** Runtime configuration, read from environment variables. */
export interface Config {
  /** Identifying User-Agent for upstream APIs. MET Norway blocks generic agents. */
  userAgent: string;
  noaaBaseUrl: string;
  metnoBaseUrl: string;
  /** S3 bucket holding the space-weather snapshot (Lambda only). */
  bucket?: string;
  /** DynamoDB table used as a cache for weather responses (Lambda only). */
  table?: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    userAgent:
      env.UPSTREAM_USER_AGENT ??
      "aurora-backend/0.1 (+https://github.com/aaron-zhlg/aurora)",
    noaaBaseUrl: env.NOAA_BASE_URL ?? "https://services.swpc.noaa.gov",
    metnoBaseUrl: env.METNO_BASE_URL ?? "https://api.met.no",
    bucket: env.SNAPSHOT_BUCKET,
    table: env.CACHE_TABLE,
  };
}
