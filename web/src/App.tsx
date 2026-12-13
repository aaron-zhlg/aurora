import { useCallback, useEffect, useRef, useState } from "react";
import { locate, locateMessage, locationDenied } from "./data/locate";
import { isFirstVisit, loadActiveId, loadPlaces, locationAsked, markLocationAsked, saveActiveId, savePlaces, withCurrent, type Place } from "./data/places";
import { loadForecast, type LoadedForecast } from "./data/source";
import { ago, fmtTime } from "./ui/format";
import { IconChevron, IconEye, IconGlobe, IconPlaces, IconRefresh, IconTonight } from "./ui/icons";
import { Places } from "./ui/Places";
import { Sky } from "./ui/Sky";
import { Tonight } from "./ui/Tonight";

type Tab = "tonight" | "sky" | "places";
const TABS: { id: Tab; label: string; icon: typeof IconTonight }[] = [
  { id: "tonight", label: "Forecast", icon: IconTonight },
  { id: "sky", label: "Sky", icon: IconGlobe },
  { id: "places", label: "Places", icon: IconPlaces },
];

function tabFromHash(): Tab {
  const h = location.hash.replace("#", "");
  if (h === "outlook") return "tonight"; // merged into the forecast page
  return (TABS.find((t) => t.id === h)?.id ?? "tonight") as Tab;
}

export function App() {
  const [places, setPlaces] = useState<Place[]>(loadPlaces);
  const [activeId, setActiveId] = useState<string>(() => loadActiveId() ?? places[0]!.id);
  const [tab, setTab] = useState<Tab>(tabFromHash);
  const [data, setData] = useState<LoadedForecast | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [nightVision, setNightVision] = useState(false);
  // Re-render each minute so "Updated … ago" and the local time stay current.
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setClock(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  const firstVisit = useRef(isFirstVisit());
  // Ask for location once per device: new visitors, and earlier visitors who were never asked.
  const shouldAsk = useRef(!locationAsked() && !places.some((p) => p.current));
  const [locating, setLocating] = useState(shouldAsk.current);
  // Hold the first forecast briefly for the position, but never indefinitely: a
  // browser may leave its permission prompt unanswered, or not show one at all.
  const [waitForLocation, setWaitForLocation] = useState(shouldAsk.current);
  const userPicked = useRef(false);
  const [locateError, setLocateError] = useState<string | null>(null);

  const active = places.find((p) => p.id === activeId) ?? places[0]!;

  /** Use the device's position: add or refresh "current" at the top, and optionally select it. */
  const locateMe = useCallback((select: boolean) => {
    setLocating(true);
    setLocateError(null);
    return locate()
      .then((here) => {
        setPlaces((prev) => {
          const next = withCurrent(prev, here);
          savePlaces(next);
          return next;
        });
        // Don't yank the view away from a place the user picked while we waited.
        if (select && !userPicked.current) {
          setActiveId(here.id);
          saveActiveId(here.id);
        }
        return true;
      })
      .catch((e) => {
        setLocateError(locateMessage(e));
        if (firstVisit.current) savePlaces(places); // remember the defaults
        return false;
      })
      .finally(() => {
        markLocationAsked();
        setLocating(false);
        setWaitForLocation(false);
      });
  }, [places]);

  // Location by default: ask on the first visit; afterwards keep "current" fresh
  // (silently, unless the user has since turned location off).
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (shouldAsk.current) {
      void locateMe(true);
      return;
    }
    if (!places.some((p) => p.current)) return;
    void locationDenied().then((denied) => {
      if (!denied) void locateMe(false);
    });
    // Once, on start.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!shouldAsk.current) return;
    const t = setTimeout(() => setWaitForLocation(false), 4_000);
    return () => clearTimeout(t);
  }, []);

  const refresh = useCallback(
    (force = false) => {
      setLoading(true);
      setError(null);
      loadForecast(active, force)
        .then(setData)
        .catch((e: Error) => setError(e.message))
        .finally(() => setLoading(false));
    },
    [active],
  );

  useEffect(() => {
    if (waitForLocation) return;
    setData(null);
    refresh();
    const id = setInterval(() => refresh(), 5 * 60_000);
    return () => clearInterval(id);
  }, [refresh, waitForLocation]);

  useEffect(() => {
    const onHash = () => setTab(tabFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("night-vision", nightVision);
  }, [nightVision]);

  const go = (t: Tab) => {
    setTab(t);
    history.replaceState(null, "", `#${t}`);
    window.scrollTo({ top: 0 });
  };

  const select = (p: Place) => {
    userPicked.current = true;
    setActiveId(p.id);
    saveActiveId(p.id);
    go("tonight");
  };
  const add = (p: Place) => {
    const next = [...places.filter((x) => x.id !== p.id), p];
    setPlaces(next);
    savePlaces(next);
    select(p);
  };
  const remove = (id: string) => {
    const next = places.filter((p) => p.id !== id);
    setPlaces(next);
    savePlaces(next);
    if (id === activeId) setActiveId(next[0]!.id);
  };

  const f = data?.forecast;
  // Times are shown in the place's own time zone; say what time it is there when
  // that differs from the device's clock.
  const nowIso = new Date(clock).toISOString();
  const thereTime = f?.location.timezone ? fmtTime(nowIso, f.location.timezone) : null;
  const thereNote = thereTime && thereTime !== fmtTime(nowIso, null) ? ` · ${thereTime} there` : "";
  const locateNotice = locateError && (
    <div className="banner span-all" role="status">
      <span>{locateError}</span>
      <button className="text-btn" style={{ flex: "none" }} onClick={() => go("places")}>Choose a city</button>
    </div>
  );
  return (
    <div className="app">
      <header className="topbar">
        <button className="place-btn" onClick={() => go("places")} aria-label={`Place: ${active.name}. Change place`}>
          <span>
            <strong>{active.name}</strong>
            <small>
              {locating && (shouldAsk.current || active.current) ? "Finding your location…" : loading ? "Updating…" : f ? `Updated ${ago(f.generatedAt)}${thereNote}` : " "}
            </small>
          </span>
          <IconChevron size={18} />
        </button>
        <span className="spacer" />
        <button className="icon-btn" onClick={() => refresh(true)} aria-label="Refresh"><IconRefresh size={19} /></button>
        <button className="icon-btn" onClick={() => setNightVision((v) => !v)} aria-pressed={nightVision} aria-label="Night vision (red) mode"><IconEye size={19} /></button>
      </header>

      <main className="screen">
        {data?.mode === "demo" && tab !== "tonight" && (
          <div className="banner span-all">Sample data: live data can't be reached from here. Open the app on the web for live data.</div>
        )}
        {locateError && tab !== "places" && !(tab === "tonight" && f) && locateNotice}
        {error && !f && (
          <div className="card span-all">
            <p>Couldn't load the forecast.</p>
            <p className="faint">{error}</p>
            <button className="text-btn" onClick={() => refresh(true)}>Try again</button>
          </div>
        )}
        {!f && !error && (
          <>
            <div className="skeleton span-all" style={{ height: 380, marginTop: 8 }} />
            <div className="skeleton" style={{ height: 200 }} />
          </>
        )}
        {f && data && tab === "tonight" && <Tonight f={f} demo={data.mode === "demo"} notice={locateNotice || null} />}
        {f && data && tab === "sky" && <Sky f={f} snapshot={data.snapshot} mode={data.mode} />}
        {tab === "places" && (
          <Places
            places={places}
            activeId={active.id}
            mode={data?.mode ?? "direct"}
            locating={locating}
            locateError={locateError}
            onLocate={() => locateMe(true).then((ok) => ok && go("tonight"))}
            onSelect={select}
            onAdd={add}
            onRemove={remove}
          />
        )}
        {f && (
          <footer className="footer span-all">
            {f.attribution.map((a) => <span key={a}>{a}</span>)}
            <span>Forecasts are estimates. Aurora can surprise in both directions.</span>
          </footer>
        )}
      </main>

      <div className="tabbar">
        <nav aria-label="Main">
          {TABS.map((t) => (
            <button key={t.id} className="tab" aria-current={tab === t.id ? "page" : undefined} onClick={() => go(t.id)}>
              <t.icon />
              {t.label}
            </button>
          ))}
        </nav>
      </div>
    </div>
  );
}
