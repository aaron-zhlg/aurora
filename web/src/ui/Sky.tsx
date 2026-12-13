import { decodeGrid, type CloudGridV1, type ForecastV1, type Snapshot } from "@aurora/core";
import { useEffect, useMemo, useState } from "react";
import { loadCloudGrid, type Mode } from "../data/source";
import { ago, fmtTime } from "./format";
import { Globe } from "./Globe";
import { IconCloud } from "./icons";
import { Sparkline } from "./Sparkline";

const CLOUDS_KEY = "aurora.globeClouds.v1";

function useCloudLayer(mode: Mode) {
  const [on, setOn] = useState(() => {
    try {
      return localStorage.getItem(CLOUDS_KEY) !== "off";
    } catch {
      return true;
    }
  });
  const [grid, setGrid] = useState<CloudGridV1 | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!on) return;
    let alive = true;
    setFailed(false);
    loadCloudGrid(mode)
      .then((g) => alive && setGrid(g))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [on, mode]);
  const toggle = () =>
    setOn((v) => {
      try {
        localStorage.setItem(CLOUDS_KEY, v ? "off" : "on");
      } catch {
        /* storage unavailable */
      }
      return !v;
    });
  const values = useMemo(() => (grid ? decodeGrid(grid.grid) : null), [grid]);
  return { on, toggle, grid, values: on ? values : null, failed: on && failed, loading: on && !grid && !failed };
}

export function Sky({ f, snapshot, mode }: { f: ForecastV1; snapshot: Snapshot; mode: Mode }) {
  const tz = f.location.timezone;
  const clouds = useCloudLayer(mode);
  const sw = f.live.solarWind;
  const series = f.live.solarWindSeries;
  return (
    <>
      <h1 className="section-title span-all" style={{ marginTop: 6 }}>The aurora right now</h1>
      <section className="card" style={{ paddingBottom: 14 }}>
        <div className="card-head" style={{ marginBottom: 0 }}>
          <h2>Aurora oval</h2>
          <button className="toggle" aria-pressed={clouds.on} onClick={clouds.toggle}>
            <IconCloud size={16} /> Clouds {clouds.loading ? "…" : clouds.on ? "on" : "off"}
          </button>
        </div>
        <Globe snapshot={snapshot} clouds={clouds.values} lat={f.location.lat} lon={f.location.lon} />
        <div className="legend" style={{ marginTop: 6 }}>
          <span>Faint</span><div className="ramp" /><span>Bright</span>
        </div>
        <p className="faint" style={{ marginTop: 10 }}>
          {snapshot.ovation
            ? `NOAA OVATION forecast for ${fmtTime(snapshot.ovation.forecastTime, tz)}. You can see aurora up to ~1000 km away, low on the horizon.`
            : "Aurora oval unavailable right now."}{" "}
          Drag to rotate.
        </p>
        {clouds.on && (
          <p className="faint" style={{ marginTop: 6 }}>
            {clouds.failed
              ? "Cloud cover can't be loaded right now."
              : clouds.grid
                ? `Clouds: ${clouds.grid.source} for ${fmtTime(clouds.grid.validTime, tz)}${tz ? "" : " UTC"}, a coarse global view (~100 km). Your forecast uses MET Norway's finer local data, so the two can differ.`
                : "Loading cloud cover…"}
          </p>
        )}
      </section>
      <section className="card">
        <div className="card-head">
          <h2>Solar wind</h2>
          <span>{sw ? `measured ${ago(sw.time)}` : "unavailable"}</span>
        </div>
        <Metric label="Bz (north–south field)" value={sw?.bz} unit="nT" hint="Negative (south) opens the door for aurora." values={series.map((s) => s.bz)} zero />
        <Metric label="Speed" value={sw?.speed} unit="km/s" hint="Faster wind delivers more energy. 500+ is fast." values={series.map((s) => s.speed)} />
        <div className="live-grid" style={{ marginTop: 16 }}>
          <div className="metric"><span>Density</span><b>{sw?.density == null ? "—" : sw.density.toFixed(1)}</b><small>p/cm³</small></div>
          <div className="metric"><span>Bt</span><b>{sw?.bt == null ? "—" : sw.bt.toFixed(1)}</b><small>nT total</small></div>
          <div className="metric"><span>Arrives</span><b>{sw?.arrivalMinutes == null ? "—" : `${sw.arrivalMinutes}′`}</b><small>at Earth</small></div>
        </div>
        <p className="faint" style={{ marginTop: 12 }}>Measured by spacecraft 1.5 million km upstream, so changes reach Earth 30–60 minutes later.</p>
      </section>
    </>
  );
}

function Metric({ label, value, unit, hint, values, zero }: { label: string; value: number | null | undefined; unit: string; hint: string; values: (number | null)[]; zero?: boolean }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 120px", gap: 12, alignItems: "center", padding: "10px 0", borderBottom: "1px solid var(--line)" }}>
      <div>
        <div className="faint" style={{ fontWeight: 600 }}>{label}</div>
        <div style={{ fontSize: 24, fontWeight: 800 }}>{value == null ? "—" : Math.abs(value) >= 100 ? Math.round(value) : value.toFixed(1)} <span className="faint">{unit}</span></div>
        <div className="faint">{hint}</div>
      </div>
      <Sparkline values={values} zero={zero} />
    </div>
  );
}
