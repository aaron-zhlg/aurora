import type { ForecastV1, HourV1 } from "@aurora/core";
import { useMemo, useState, type ReactNode } from "react";
import { AuroraSky } from "./AuroraSky";
import { ACTIVITY_LABEL, cloudLabel, fmtHour, fmtTime, kpNeededLabel, LEVEL, moonName, scoreColor, SKY_LABEL } from "./format";
import { IconActivity, IconArrow, IconCloud, IconMoon } from "./icons";
import { Sparkline } from "./Sparkline";

export function Tonight({ f, demo, notice }: { f: ForecastV1; demo?: boolean; notice?: ReactNode }) {
  const tz = f.location.timezone;
  const v = f.verdict;
  const level = LEVEL[v.level];
  const hue = v.level === "go" ? "green" : v.level === "maybe" ? "amber" : "slate";

  return (
    <>
      <section className="hero span-all" style={{ ["--level" as string]: level.color }}>
        <AuroraSky intensity={v.score / 100} hue={hue} />
        {(demo || notice) && (
          <div style={{ marginBottom: "auto", display: "grid", gap: 8 }}>
            {notice}
            {demo && <div className="banner" style={{ backdropFilter: "blur(8px)" }}>Sample data: live data can't be reached from here.</div>}
          </div>
        )}
        <div className="verdict-level"><i />{level.label}</div>
        <h1 className="headline">{v.headline}</h1>
        <p className="detail">{v.detail}</p>
        <div className="hero-row">
          <div className="score" aria-label={`Score ${v.score} out of 100`}>
            <b>{v.score}</b>
            <span>out of<br />100</span>
          </div>
          {v.bestStart && v.bestEnd && (
            <div className="window-pill">
              <IconMoon size={16} />
              {fmtTime(v.bestStart, tz)} – {fmtTime(v.bestEnd, tz)}
            </div>
          )}
        </div>
      </section>
      <HourStrip f={f} />
      <Factors f={f} />
      <Live f={f} />
    </>
  );
}

function HourStrip({ f }: { f: ForecastV1 }) {
  const tz = f.location.timezone;
  const night = f.nights[0];
  const hours = useMemo(() => {
    if (!night) return f.hourly.slice(0, 24);
    const s = Date.parse(night.start) - 2 * 3_600_000;
    const e = Date.parse(night.end) + 3_600_000;
    return f.hourly.filter((h) => {
      const t = Date.parse(h.time);
      return t >= s && t < e;
    });
  }, [f, night]);
  const bestTime = night?.bestTime ?? null;
  const [picked, setPicked] = useState<string | null>(null);
  const sel: HourV1 | undefined = hours.find((h) => h.time === (picked ?? bestTime)) ?? hours[0];

  return (
    <section className="card">
      <div className="card-head">
        <h2>Hour by hour</h2>
        {night && <span>Dark {fmtTime(night.start, tz)} – {fmtTime(night.end, tz)}</span>}
      </div>
      <div className="strip" role="group" aria-label="Aurora score by hour">
        {hours.map((h) => (
          <button
            key={h.time}
            className={`hour${h.time === bestTime ? " best" : ""}`}
            aria-pressed={sel?.time === h.time}
            aria-label={`${fmtTime(h.time, tz)}: score ${h.score}`}
            onClick={() => setPicked(h.time)}
          >
            <div className="bar-wrap">
              <div className="bar" style={{ height: `${Math.max(3, h.score)}%`, background: scoreColor(h.score) }} />
            </div>
            <span className="t">{fmtHour(h.time, tz)}</span>
            <span className="c">{h.cloudCover === null ? "" : `${h.cloudCover}%`}</span>
          </button>
        ))}
      </div>
      {sel && (
        <div className="hour-detail">
          <div><b>{fmtTime(sel.time, tz)}</b><span>Time</span></div>
          <div><b style={{ color: scoreColor(sel.score) }}>{sel.score}</b><span>Score</span></div>
          <div><b>{sel.kp === null ? "—" : sel.kp.toFixed(1)}</b><span>Kp</span></div>
          <div><b>{sel.cloudCover === null ? "—" : `${sel.cloudCover}%`}</b><span>Cloud</span></div>
        </div>
      )}
    </section>
  );
}

function Factors({ f }: { f: ForecastV1 }) {
  const tz = f.location.timezone;
  const { activity, clouds, darkness } = f.factors;
  const weak = f.verdict.limitingFactor;
  return (
    <section className="factors" aria-label="What decides tonight">
      <div className={`factor${weak === "activity" ? " weak" : ""}`}>
        <IconActivity />
        <span className="k">Activity</span>
        <span className="v">{ACTIVITY_LABEL[activity.level]}</span>
        <span className="s">{activity.kp === null ? "Kp —" : `Kp ${activity.kp.toFixed(0)} tonight`}</span>
      </div>
      <div className={`factor${weak === "clouds" ? " weak" : ""}`}>
        <IconCloud />
        <span className="k">Sky</span>
        <span className="v">{cloudLabel(clouds.cloudCover)}</span>
        <span className="s">{clouds.cloudCover === null ? "No cloud data" : `${clouds.cloudCover}% cloud`}</span>
      </div>
      <div className={`factor${weak === "darkness" ? " weak" : ""}`}>
        <IconMoon />
        <span className="k">Darkness</span>
        <span className="v">
          {darkness.darkFrom
            ? Date.parse(darkness.darkFrom) <= Date.now()
              ? "Dark now"
              : `From ${fmtTime(darkness.darkFrom, tz)}`
            : SKY_LABEL[darkness.sky]}
        </span>
        <span className="s">Moon {Math.round(darkness.moonIllumination * 100)}% · {moonName(f.moon.phase).split(" ")[0]}</span>
      </div>
    </section>
  );
}

function Live({ f }: { f: ForecastV1 }) {
  const sw = f.live.solarWind;
  const bz = sw?.bzAvg30m ?? sw?.bz ?? null;
  const south = bz !== null && bz < 0;
  let note = "Solar wind data is unavailable right now.";
  if (sw) {
    if (bz !== null && bz <= -5) note = `Bz is pointing south — activity is likely to rise in about ${sw.arrivalMinutes ?? 45} minutes.`;
    else if (bz !== null && bz < 0) note = "Bz is slightly south — conditions are mildly favourable.";
    else note = "Bz is pointing north — the solar wind isn't coupling well right now.";
  }
  return (
    <section className="card">
      <div className="card-head">
        <h2><span className="dot-live" />Right now</h2>
        <span>{kpNeededLabel(f.location.kpNeeded)}</span>
      </div>
      <div className="live-grid">
        <div className="metric">
          <span>Kp index</span>
          <b>{f.live.kp === null ? "—" : f.live.kp.toFixed(1)}</b>
          <small>Global activity</small>
        </div>
        <div className="metric">
          <span>Bz</span>
          <b style={{ color: south ? "var(--aurora)" : undefined, display: "flex", alignItems: "center", gap: 2 }}>
            {bz === null ? "—" : bz.toFixed(1)}
            {bz !== null && <IconArrow size={18} angle={south ? 0 : 180} />}
          </b>
          <small>nT · {south ? "south" : "north"}</small>
        </div>
        <div className="metric">
          <span>Wind</span>
          <b>{sw?.speed == null ? "—" : Math.round(sw.speed)}</b>
          <small>km/s</small>
        </div>
      </div>
      {f.live.solarWindSeries.length > 4 && (
        <div style={{ marginTop: 14 }}>
          <Sparkline values={f.live.solarWindSeries.map((s) => s.bz)} zero color={south ? "var(--aurora)" : "var(--ink-2)"} />
          <div className="kp-axis"><span>Bz, last 3 h</span><span>now</span></div>
        </div>
      )}
      <p className="live-note">{note}</p>
    </section>
  );
}
