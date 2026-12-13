import type { Place } from "./places";

export type LocateError = "unsupported" | "denied" | "unavailable";

/** The browser's language as a two-letter code, for place names ("zh", "en", …). */
export function uiLanguage(): string {
  return (navigator.language || "en").slice(0, 2).toLowerCase();
}

/** Whether the user has already refused location, without prompting. */
export async function locationDenied(): Promise<boolean> {
  try {
    const status = await navigator.permissions?.query({ name: "geolocation" as PermissionName });
    return status?.state === "denied";
  } catch {
    return false;
  }
}

function position(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject("unsupported" satisfies LocateError);
    navigator.geolocation.getCurrentPosition(resolve, (e) => reject((e.code === e.PERMISSION_DENIED ? "denied" : "unavailable") satisfies LocateError), {
      maximumAge: 10 * 60_000,
      timeout: 15_000,
    });
  });
}

/**
 * Name for a position (city or district), from BigDataCloud's free client-side
 * reverse geocoding. Coordinates are rounded to ~1 km before they leave the device.
 */
async function placeName(lat: number, lon: number): Promise<{ name: string; region?: string } | null> {
  try {
    const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=${uiLanguage()}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(6_000) });
    if (!res.ok) return null;
    const j = (await res.json()) as { city?: string; locality?: string; principalSubdivision?: string; countryName?: string };
    const name = j.city || j.locality || j.principalSubdivision;
    if (!name) return null;
    const region = [j.principalSubdivision !== name ? j.principalSubdivision : undefined, j.countryName].filter(Boolean).join(", ");
    return { name, ...(region ? { region } : {}) };
  } catch {
    return null;
  }
}

/** The device's position as a Place. Rejects with a LocateError. */
export async function locate(): Promise<Place> {
  const pos = await position();
  const lat = Math.round(pos.coords.latitude * 100) / 100;
  const lon = Math.round(pos.coords.longitude * 100) / 100;
  const named = await placeName(lat, lon);
  return {
    id: "current",
    name: named?.name ?? "My location",
    ...(named?.region ? { region: named.region } : {}),
    lat,
    lon,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    current: true,
  };
}

export function locateMessage(e: unknown): string {
  if (e === "unsupported") return "Location isn't available in this browser. Search for a city instead.";
  if (e === "denied") return "Location is turned off for this site. Allow it in the browser's settings, or search for a city.";
  return "Couldn't get your location right now. Try again, or search for a city.";
}
