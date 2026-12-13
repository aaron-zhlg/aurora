import type { ActivityLevel, SkyPhase, VerdictLevel } from "@aurora/core";

export function fmtTime(iso: string | null | undefined, tz: string | null): string {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: tz ?? undefined }).format(new Date(iso));
  } catch {
    return new Date(iso).toISOString().slice(11, 16);
  }
}

export function fmtHour(iso: string, tz: string | null): string {
  return fmtTime(iso, tz).slice(0, 2);
}

function dayKey(d: Date, tz: string | null): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz ?? undefined }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

/**
 * "Tonight", "Tomorrow", or "Tue" for a night, dated by the evening it begins.
 * After midnight the night in progress still belongs to yesterday's date: its
 * `start` is the current hour, so the date comes from 12 h before it ends.
 */
export function nightLabel(night: { start: string; end: string }, tz: string | null, index: number): { title: string; sub: string } {
  const d = new Date(Date.parse(night.end) - 12 * 3_600_000);
  let sub: string;
  try {
    sub = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: tz ?? undefined }).format(d);
  } catch {
    sub = d.toDateString();
  }
  if (index === 0) return { title: "Tonight", sub };
  const today = dayKey(new Date(), tz);
  const tomorrow = dayKey(new Date(Date.now() + 86_400_000), tz);
  const key = dayKey(d, tz);
  if (index === 1 && (key === tomorrow || key === today)) return { title: "Tomorrow", sub };
  return { title: sub.split(" ")[0] ?? sub, sub };
}

export function ago(iso: string | null | undefined): string {
  if (!iso) return "never";
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}

export const LEVEL: Record<VerdictLevel, { label: string; color: string }> = {
  go: { label: "Good chance", color: "var(--go)" },
  maybe: { label: "Possible", color: "var(--maybe)" },
  unlikely: { label: "Unlikely", color: "var(--unlikely)" },
  no_darkness: { label: "No darkness", color: "var(--unlikely)" },
};

export function scoreColor(score: number): string {
  if (score >= 50) return "var(--go)";
  if (score >= 25) return "var(--maybe)";
  return "rgba(140, 151, 171, 0.55)";
}

export const ACTIVITY_LABEL: Record<ActivityLevel, string> = {
  quiet: "Quiet",
  low: "Low",
  moderate: "Moderate",
  strong: "Strong",
  storm: "Storm",
};

export function cloudLabel(c: number | null): string {
  if (c === null) return "Unknown";
  if (c < 20) return "Clear";
  if (c < 50) return "Partly cloudy";
  if (c < 80) return "Mostly cloudy";
  return "Overcast";
}

export const SKY_LABEL: Record<SkyPhase, string> = {
  day: "Daylight",
  civil: "Twilight",
  nautical: "Dusk",
  astronomical: "Nearly dark",
  night: "Dark",
};

export function kpNeededLabel(kp: number): string {
  if (kp <= 1) return "Here, aurora shows on most clear, dark nights";
  if (kp > 9) return "Here, aurora shows only in an extreme storm";
  return `Here, aurora needs about Kp ${Math.ceil(kp)} to reach the horizon`;
}

/** A few words for a card header. */
export function kpNeededShort(kp: number): string {
  if (kp <= 1) return "Most nights here";
  if (kp > 9) return "Here: extreme storms only";
  return `Here: needs Kp ${Math.ceil(kp)}+`;
}

export function moonName(phase: number): string {
  const names = ["New moon", "Waxing crescent", "First quarter", "Waxing gibbous", "Full moon", "Waning gibbous", "Last quarter", "Waning crescent"];
  return names[Math.round(phase * 8) % 8]!;
}
