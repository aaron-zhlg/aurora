import type { ForecastV1, HourV1 } from "@aurora/core";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { fmtHour, fmtTime } from "./format";

const isNow = (iso: string) => {
  const t = Date.parse(iso);
  return Date.now() >= t && Date.now() < t + 3_600_000;
};

/** Sky brightness from the sun's altitude, in words a non-astronomer uses. */
function skyWord(h: HourV1): "Day" | "Dusk" | "Dark" {
  if (h.sunAltitude > 0) return "Day";
  if (h.sunAltitude > -12) return "Dusk";
  return "Dark";
}

function needText(need: number): string {
  if (need > 9) return "only an extreme storm reaches here";
  return `this place needs about Kp ${Math.max(0, need).toFixed(0)}`;
}

/** One plain sentence on what decides this hour. */
export function explainHour(h: HourV1, f: ForecastV1): { title: string; text: string } {
  const look = f.location.lat >= 0 ? "north" : "south";
  const title = isNow(h.time) ? "Now" : fmtTime(h.time, f.location.timezone);
  if (h.darkness < 0.1) return { title, text: "Still daylight. Too bright to see aurora." };
  const reasons: string[] = [];
  if (h.cloudCover !== null && h.cloudCover >= 70) reasons.push(`${h.cloudCover}% cloud covers the sky`);
  if (h.activity < 0.15) reasons.push(`activity is too weak to reach here (Kp ${h.kp?.toFixed(1) ?? "—"}; ${needText(f.location.kpNeeded)})`);
  if (h.darkness < 0.5) reasons.push(skyWord(h) === "Dusk" ? "it's still twilight" : "moonlight brightens the sky");
  const why = reasons.length ? reasons.join(", and ") : "";
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  if (h.score >= 50) return { title, text: `Good chance: dark, clear enough and active. Look ${look}, low on the horizon.` };
  if (h.score >= 25) return { title, text: `Possible. ${why ? cap(why) + "." : "Borderline conditions."} Look ${look}.` };
  return { title, text: why ? `Unlikely: ${why}.` : "Unlikely: conditions are weak." };
}


/** The weekday over the first hour of each new local day ("Tue"), else nothing. */
function dayMark(iso: string, tz: string | null): string {
  if (fmtHour(iso, tz) !== "00") return "";
  try {
    return new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: tz ?? undefined }).format(new Date(iso));
  } catch {
    return "";
  }
}

const mix = (color: string, pct: number) => `color-mix(in srgb, ${color} ${Math.round(pct)}%, transparent)`;

/**
 * Hour by hour, as a small table: the chance, and the three things it's made of
 * (activity, clouds, darkness). A chance needs all three, so whichever row is
 * poor explains a low chance at a glance. Tap a column for a sentence on it.
 */
export function Timeline({ f }: { f: ForecastV1 }) {
  const tz = f.location.timezone;
  const night = f.nights[0];
  const hours = useMemo(() => {
    if (!night) return f.hourly.slice(0, 24);
    // From now (so the table starts where the user is), unless tonight is still a
    // long way off; then from shortly before dark.
    const nowHour = Math.floor(Date.now() / 3_600_000) * 3_600_000;
    const beforeDark = Date.parse(night.start) - 2 * 3_600_000;
    const s = beforeDark - nowHour <= 12 * 3_600_000 ? Math.min(nowHour, beforeDark) : beforeDark;
    const e = Date.parse(night.end) + 3_600_000;
    return f.hourly.filter((h) => {
      const t = Date.parse(h.time);
      return t >= s && t < e;
    });
  }, [f, night]);
  const best = night?.bestTime ?? null;
  const [picked, setPicked] = useState<string | null>(null);
  // With a good hour tonight, start on it; otherwise stay on now and explain it.
  const selTime = picked ?? best ?? hours.find((h) => isNow(h.time))?.time ?? hours[0]?.time ?? null;
  const sel = hours.find((h) => h.time === selTime) ?? hours[0];
  const explained = sel ? explainHour(sel, f) : null;

  // Start scrolled to the selected hour, so the useful part is in view.
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Only scroll when the selected hour would otherwise be out of view, so "Now"
    // stays visible whenever it can.
    const box = scroller.current;
    const el = box?.querySelector<HTMLElement>(`[data-time="${selTime}"]`);
    if (el && box && el.offsetLeft + el.offsetWidth > box.clientWidth) box.scrollLeft = Math.max(0, el.offsetLeft - 76 - 46);
    // Only when the forecast changes, not on every tap.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f]);

  // Full daylight can't matter for aurora: fold each run of it into one narrow
  // column, so "Now" and the start of the night fit on one screen.
  type Col = { kind: "hour"; key: string; h: HourV1 } | { kind: "gap"; key: string; hours: HourV1[] };
  const cols = useMemo(() => {
    const out: Col[] = [];
    let run: HourV1[] = [];
    const flush = () => {
      if (run.length >= 2) out.push({ kind: "gap", key: `gap-${run[0]!.time}`, hours: run });
      else run.forEach((h) => out.push({ kind: "hour", key: h.time, h }));
      run = [];
    };
    for (const h of hours) {
      if (skyWord(h) === "Day" && !isNow(h.time)) run.push(h);
      else {
        flush();
        out.push({ kind: "hour", key: h.time, h });
      }
    }
    flush();
    return out;
  }, [hours]);
  const row = (render: (h: HourV1) => React.ReactNode, gapText: string) =>
    cols.map((c) =>
      c.kind === "hour" ? (
        render(c.h)
      ) : (
        <div key={c.key} {...gap(c)} style={{ background: gapText === "Day" ? "rgba(255, 207, 122, 0.22)" : undefined }}>
          <span className="dim">{gapText}</span>
        </div>
      ),
    );
  const gap = (c: Extract<Col, { kind: "gap" }>) => ({
    "data-time": c.hours[0]!.time,
    className: `tl-cell tl-gap${c.hours.some((h) => h.time === sel?.time) ? " sel" : ""}`,
    onClick: () => setPicked(c.hours[0]!.time),
  });

  const col = (h: HourV1) => ({
    "data-time": h.time,
    className: `tl-cell${sel?.time === h.time ? " sel" : ""}`,
    onClick: () => setPicked(h.time),
  });

  return (
    <section className="card">
      <div className="card-head">
        <h2>Hour by hour</h2>
        {night && (
          <span>
            {Date.parse(night.start) <= Date.now() ? `Dark until ${fmtTime(night.end, tz)}` : `Dark ${fmtTime(night.start, tz)} – ${fmtTime(night.end, tz)}`}
          </span>
        )}
      </div>
      <div className="tl" ref={scroller}>
        <div className="tl-grid" style={{ gridTemplateColumns: `76px ${cols.map((c) => (c.kind === "hour" ? "46px" : "44px")).join(" ")}` }}>
          <div className="tl-label tl-head" />
          {cols.map((c) =>
            c.kind === "gap" ? (
              <button key={c.key} {...gap(c)} className={`${gap(c).className} tl-hour`} aria-label={`Daylight ${fmtTime(c.hours[0]!.time, tz)} to ${fmtTime(c.hours.at(-1)!.time, tz)}`}>
                <small>{dayMark(c.hours[0]!.time, tz)}</small>
                {fmtHour(c.hours[0]!.time, tz)}–{fmtHour(c.hours.at(-1)!.time, tz)}
              </button>
            ) : (
              <button key={c.key} {...col(c.h)} className={`${col(c.h).className} tl-hour${c.h.time === best ? " best" : ""}`} aria-label={`${fmtTime(c.h.time, tz)}: chance ${c.h.score} out of 100`}>
                <small>{dayMark(c.h.time, tz)}</small>
                {isNow(c.h.time) ? "Now" : fmtHour(c.h.time, tz)}
              </button>
            ),
          )}

          <div className="tl-label"><b>Chance</b><small>0–100</small></div>
          {row((h) => (
            <div key={h.time} {...col(h)} style={{ background: h.score >= 50 ? mix("var(--go)", 30 + h.score / 2) : h.score >= 25 ? mix("var(--maybe)", 30 + h.score) : undefined }}>
              <b className={h.score < 25 ? "dim" : ""} style={{ color: h.score >= 25 ? "#05070d" : undefined }}>{h.score}</b>
            </div>
          ), "0")}

          <div className="tl-label"><span>Activity</span><small>Kp</small></div>
          {row((h) => (
            <div key={h.time} {...col(h)} style={{ background: mix("var(--aurora-deep)", 6 + h.activity * 40) }}>
              {h.kp === null ? "—" : h.kp.toFixed(1)}
            </div>
          ), "")}

          <div className="tl-label"><span>Clouds</span><small>% of sky</small></div>
          {row((h) => (
            <div key={h.time} {...col(h)} style={{ background: h.cloudCover === null ? undefined : `rgba(200, 212, 235, ${0.03 + (h.cloudCover / 100) * 0.26})` }}>
              {h.cloudCover === null ? "—" : `${h.cloudCover}%`}
            </div>
          ), "")}

          <div className="tl-label"><span>Sky</span><small>sun &amp; moon</small></div>
          {row((h) => {
            const w = skyWord(h);
            return (
              <div key={h.time} {...col(h)} style={{ background: w === "Day" ? "rgba(255, 207, 122, 0.22)" : w === "Dusk" ? "rgba(140, 160, 230, 0.16)" : `rgba(70, 90, 170, ${0.06 + (1 - h.darkness) * 0.2})` }}>
                {w}
              </div>
            );
          }, "Day")}
        </div>
      </div>
      {explained && (
        <p className="tl-explain" aria-live="polite">
          <b>{explained.title}</b> {explained.text}
        </p>
      )}
      <p className="faint" style={{ marginTop: 8, fontSize: 12 }}>
        Chance needs all three: activity, a clear sky and darkness. Tap an hour for details.
      </p>
    </section>
  );
}
