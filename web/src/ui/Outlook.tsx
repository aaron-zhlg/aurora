import type { ForecastV1 } from "@aurora/core";
import { cloudLabel, fmtTime, kpNeededLabel, LEVEL, nightLabel, scoreColor } from "./format";
import { IconCloud, IconMoon } from "./icons";

export function Outlook({ f }: { f: ForecastV1 }) {
  const tz = f.location.timezone;
  return (
    <>
      <h1 className="section-title span-all" style={{ marginTop: 6 }}>Next three nights</h1>
      <section className="card">
        {f.nights.length === 0 && <p className="muted">No dark hours in the next three days at this location.</p>}
        {f.nights.map((n, i) => {
          const lbl = nightLabel(n.start, tz, i);
          const lv = LEVEL[n.level];
          return (
            <div className="night" key={n.start} style={{ ["--level" as string]: lv.color }}>
              <div className="date">
                <b>{lbl.title}</b>
                <span>{lbl.sub}</span>
              </div>
              <div>
                <div className="meter"><i style={{ width: `${Math.max(3, n.score)}%`, background: scoreColor(n.score) }} /></div>
                <div className="meta">
                  <span>{n.bestTime ? `Best ${fmtTime(n.bestTime, tz)}` : "No good window"}</span>
                  <span>Kp {n.kpMax === null ? "—" : n.kpMax.toFixed(0)}</span>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><IconCloud size={14} />{n.cloudCover === null ? "—" : `${n.cloudCover}%`}</span>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><IconMoon size={14} />{Math.round(n.moonIllumination * 100)}%</span>
                </div>
              </div>
              <span className="chip">{n.score}</span>
            </div>
          );
        })}
      </section>
      <KpChart f={f} />
      <section className="card">
        <div className="card-head"><h2>How to read this</h2></div>
        <p className="muted" style={{ fontSize: 14 }}>
          The score combines three things for each hour: whether the aurora reaches your latitude (Kp and the live
          aurora oval), how cloudy it will be ({cloudLabel(f.factors.clouds.cloudCover).toLowerCase()} tonight), and how dark
          the sky is (twilight and moonlight). 50 and above is worth going out for.
        </p>
      </section>
    </>
  );
}

function KpChart({ f }: { f: ForecastV1 }) {
  const tz = f.location.timezone;
  const pts = f.live.kpTimeline;
  if (pts.length === 0) return null;
  const need = f.location.kpNeeded;
  const now = Date.now();
  const first = Date.parse(pts[0]!.time);
  const last = Date.parse(pts.at(-1)!.time) + 3 * 3_600_000;
  const nowPct = ((now - first) / (last - first)) * 100;
  const color = (kp: number) => (kp >= 7 ? "var(--violet)" : kp >= 5 ? "var(--aurora)" : kp >= 4 ? "var(--aurora-deep)" : "rgba(140,151,171,0.5)");
  const labels = [pts[0]!, pts[Math.floor(pts.length / 2)]!, pts.at(-1)!];

  return (
    <section className="card">
      <div className="card-head">
        <h2>Kp forecast</h2>
        <span>NOAA, 3-hourly</span>
      </div>
      <div className="kp-chart" role="img" aria-label={`Kp from ${pts[0]!.kp} to ${pts.at(-1)!.kp}; ${kpNeededLabel(need)}`}>
        {pts.map((p) => (
          <div key={p.time} className={`b${p.kind === "predicted" ? " pred" : ""}`} style={{ height: `${(p.kp / 9) * 100}%`, background: color(p.kp) }} title={`${fmtTime(p.time, tz)} Kp ${p.kp.toFixed(1)}`} />
        ))}
        {need > 0 && need <= 9 && (
          <div className="need" style={{ bottom: `${(need / 9) * 100}%` }}><span>Needed here · Kp {need.toFixed(0)}</span></div>
        )}
        {nowPct > 0 && nowPct < 100 && <div className="now" style={{ left: `${nowPct}%` }} />}
      </div>
      <div className="kp-axis">
        {labels.map((p) => <span key={p.time}>{new Date(p.time).toLocaleDateString("en-GB", { weekday: "short", timeZone: tz ?? undefined })}</span>)}
      </div>
      <p className="faint" style={{ marginTop: 12 }}>{kpNeededLabel(need)}. Faded bars are predictions.</p>
    </section>
  );
}
