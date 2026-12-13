import { useCallback, useEffect, useState } from "react";
import { loadActiveId, loadPlaces, saveActiveId, savePlaces, type Place } from "./data/places";
import { loadForecast, type LoadedForecast } from "./data/source";
import { ago } from "./ui/format";
import { IconChevron, IconEye, IconGlobe, IconOutlook, IconPlaces, IconRefresh, IconTonight } from "./ui/icons";
import { Outlook } from "./ui/Outlook";
import { Places } from "./ui/Places";
import { Sky } from "./ui/Sky";
import { Tonight } from "./ui/Tonight";

type Tab = "tonight" | "outlook" | "sky" | "places";
const TABS: { id: Tab; label: string; icon: typeof IconTonight }[] = [
  { id: "tonight", label: "Tonight", icon: IconTonight },
  { id: "outlook", label: "Outlook", icon: IconOutlook },
  { id: "sky", label: "Sky", icon: IconGlobe },
  { id: "places", label: "Places", icon: IconPlaces },
];

function tabFromHash(): Tab {
  const h = location.hash.replace("#", "");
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

  const active = places.find((p) => p.id === activeId) ?? places[0]!;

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
    setData(null);
    refresh();
    const id = setInterval(() => refresh(), 5 * 60_000);
    return () => clearInterval(id);
  }, [refresh]);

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
  return (
    <div className="app">
      <header className="topbar">
        <button className="place-btn" onClick={() => go("places")} aria-label={`Place: ${active.name}. Change place`}>
          <span>
            <strong>{active.name}</strong>
            <small>{loading ? "Updating…" : f ? `Updated ${ago(f.generatedAt)}` : " "}</small>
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
        {f && data && tab === "tonight" && <Tonight f={f} demo={data.mode === "demo"} />}
        {f && data && tab === "outlook" && <Outlook f={f} />}
        {f && data && tab === "sky" && <Sky f={f} snapshot={data.snapshot} />}
        {tab === "places" && (
          <Places places={places} activeId={active.id} mode={data?.mode ?? "direct"} onSelect={select} onAdd={add} onRemove={remove} />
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
