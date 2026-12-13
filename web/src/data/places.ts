import { uiLanguage } from "./locate";

export interface Place {
  id: string;
  name: string;
  region?: string;
  lat: number;
  lon: number;
  timezone?: string;
  /** True for the device's own position. */
  current?: boolean;
}

/** Well-known aurora destinations, offered as suggestions. */
export const SUGGESTED_PLACES: Place[] = [
  { id: "tromso", name: "Tromsø", region: "Norway", lat: 69.65, lon: 18.96, timezone: "Europe/Oslo" },
  { id: "abisko", name: "Abisko", region: "Sweden", lat: 68.35, lon: 18.83, timezone: "Europe/Stockholm" },
  { id: "rovaniemi", name: "Rovaniemi", region: "Finland", lat: 66.5, lon: 25.73, timezone: "Europe/Helsinki" },
  { id: "reykjavik", name: "Reykjavík", region: "Iceland", lat: 64.15, lon: -21.94, timezone: "Atlantic/Reykjavik" },
  { id: "fairbanks", name: "Fairbanks", region: "Alaska", lat: 64.84, lon: -147.72, timezone: "America/Anchorage" },
  { id: "yellowknife", name: "Yellowknife", region: "Canada", lat: 62.45, lon: -114.37, timezone: "America/Yellowknife" },
  { id: "mohe", name: "Mohe", region: "China", lat: 52.97, lon: 122.54, timezone: "Asia/Shanghai" },
  { id: "edinburgh", name: "Edinburgh", region: "Scotland", lat: 55.95, lon: -3.19, timezone: "Europe/London" },
  { id: "queenstown", name: "Queenstown", region: "New Zealand", lat: -45.03, lon: 168.66, timezone: "Pacific/Auckland" },
  { id: "hobart", name: "Hobart", region: "Tasmania", lat: -42.88, lon: 147.33, timezone: "Australia/Hobart" },
];

const KEY = "aurora.places.v1";
const ACTIVE_KEY = "aurora.activePlace.v1";

export function loadPlaces(): Place[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const list = JSON.parse(raw) as Place[];
      if (Array.isArray(list) && list.length) return list;
    }
  } catch {
    /* storage unavailable */
  }
  return [SUGGESTED_PLACES[0]!, SUGGESTED_PLACES[3]!, SUGGESTED_PLACES[6]!];
}

const ASKED_KEY = "aurora.locationAsked.v1";

/** Whether we've asked for location on this device (once, then the user's choice stands). */
export function locationAsked(): boolean {
  try {
    return localStorage.getItem(ASKED_KEY) !== null;
  } catch {
    return true;
  }
}

export function markLocationAsked(): void {
  try {
    localStorage.setItem(ASKED_KEY, new Date().toISOString());
  } catch {
    /* storage unavailable */
  }
}

/** True until the user has a saved list: the first visit on this device. */
export function isFirstVisit(): boolean {
  try {
    return localStorage.getItem(KEY) === null;
  } catch {
    return false;
  }
}

/** Put the device's position first in the list, replacing any older one. */
export function withCurrent(places: Place[], current: Place): Place[] {
  return [current, ...places.filter((p) => p.id !== current.id)];
}

export function savePlaces(places: Place[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(places));
  } catch {
    /* storage unavailable */
  }
}

export function loadActiveId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_KEY);
  } catch {
    return null;
  }
}

export function saveActiveId(id: string): void {
  try {
    localStorage.setItem(ACTIVE_KEY, id);
  } catch {
    /* storage unavailable */
  }
}

export interface GeocodeResult extends Place {}

/**
 * Place search, worldwide (Open-Meteo geocoding, free, CORS-enabled). Names come
 * back in the browser's language, and queries can be typed in it (e.g. 北京).
 */
export async function searchPlaces(query: string, signal?: AbortSignal): Promise<GeocodeResult[]> {
  const url = `https://geocoding-api.open-meteo.com/v1/search?count=10&language=${uiLanguage()}&format=json&name=${encodeURIComponent(query)}`;
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`Search failed (${res.status})`);
  const json = (await res.json()) as {
    results?: { id: number; name: string; admin1?: string; country?: string; latitude: number; longitude: number; timezone?: string }[];
  };
  return (json.results ?? []).map((r) => ({
    id: `geo-${r.id}`,
    name: r.name,
    region: [r.admin1, r.country].filter(Boolean).join(", "),
    lat: Math.round(r.latitude * 100) / 100,
    lon: Math.round(r.longitude * 100) / 100,
    timezone: r.timezone,
  }));
}
