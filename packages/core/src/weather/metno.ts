import { z } from "zod";
import type { CloudHour } from "./types.js";

/** MET Norway Locationforecast 2.0 (compact). Free, CC BY 4.0, commercial use allowed. */
const schema = z.object({
  properties: z.object({
    meta: z.object({ updated_at: z.string() }).partial().optional(),
    timeseries: z.array(
      z.object({
        time: z.string(),
        data: z
          .object({
            instant: z.object({
              details: z.object({ cloud_area_fraction: z.number().optional() }).loose(),
            }),
          })
          .loose(),
      }),
    ),
  }),
});

export function parseLocationforecast(json: unknown): { updatedAt: string; hours: CloudHour[] } {
  const data = schema.parse(json);
  const hours: CloudHour[] = [];
  for (const entry of data.properties.timeseries) {
    const cloud = entry.data.instant.details.cloud_area_fraction;
    const t = new Date(entry.time);
    if (cloud === undefined || Number.isNaN(t.getTime())) continue;
    hours.push({ time: t.toISOString(), cloudCover: Math.round(Math.max(0, Math.min(100, cloud))) });
  }
  return { updatedAt: data.properties.meta?.updated_at ?? new Date().toISOString(), hours };
}
