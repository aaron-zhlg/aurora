/** Hourly cloud cover for a location, provider-agnostic. */
export interface CloudHour {
  /** ISO, UTC, on the hour. */
  time: string;
  /** Total cloud cover, 0–100 %. */
  cloudCover: number;
}

export interface CloudForecast {
  provider: string;
  updatedAt: string;
  hours: CloudHour[];
}

export interface WeatherProvider {
  readonly name: string;
  cloudForecast(lat: number, lon: number): Promise<CloudForecast>;
}
