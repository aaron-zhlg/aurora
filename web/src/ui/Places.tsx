import { summarize, type PlaceSummaryV1 } from "@aurora/core";
import { useEffect, useRef, useState } from "react";
import { loadForecast, type Mode } from "../data/source";
import { searchPlaces, SUGGESTED_PLACES, type Place } from "../data/places";
import { fmtTime, LEVEL } from "./format";
import { IconClose, IconLocate, IconPlus } from "./icons";

interface Props {
  places: Place[];
  activeId: string;
  mode: Mode;
  locating: boolean;
  locateError: string | null;
  onLocate: () => void;
  onSelect: (p: Place) => void;
  onAdd: (p: Place) => void;
  onRemove: (id: string) => void;
}

export function Places({ places, activeId, mode, locating, locateError, onLocate, onSelect, onAdd, onRemove }: Props) {
  const [summaries, setSummaries] = useState<Record<string, PlaceSummaryV1>>({});
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Place[]>([]);
  const [searching, setSearching] = useState(false);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    let alive = true;
    for (const p of places) {
      loadForecast(p)
        .then((r) => alive && setSummaries((s) => ({ ...s, [p.id]: summarize(r.forecast) })))
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, [places]);

  const abort = useRef<AbortController | null>(null);
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2 || mode === "demo") {
      setResults([]);
      return;
    }
    const t = setTimeout(() => {
      abort.current?.abort();
      const ctrl = new AbortController();
      abort.current = ctrl;
      setSearching(true);
      searchPlaces(q, ctrl.signal)
        .then(setResults)
        .catch(() => {})
        .finally(() => setSearching(false));
    }, 250);
    return () => clearTimeout(t);
  }, [query, mode]);

  const saved = new Set(places.map((p) => p.id));
  const suggestions = (query.trim().length >= 2 && mode !== "demo"
    ? results
    : SUGGESTED_PLACES.filter((p) => !saved.has(p.id) && (!query || p.name.toLowerCase().includes(query.toLowerCase())))
  ).slice(0, 8);

  return (
    <>
      <h1 className="section-title span-all" style={{ marginTop: 6 }}>Where to look tonight</h1>
      <section className="card">
        <div className="card-head">
          <h2>Your places</h2>
          <button className="text-btn" onClick={() => setEditing((e) => !e)}>{editing ? "Done" : "Edit"}</button>
        </div>
        {[...places]
          // Your own location first, then by tonight's chances.
          .sort((a, b) => Number(!!b.current) - Number(!!a.current) || (summaries[b.id]?.score ?? -1) - (summaries[a.id]?.score ?? -1))
          .map((p) => {
            const s = summaries[p.id];
            const lv = s ? LEVEL[s.level] : null;
            return (
              <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <button className="place-row" onClick={() => onSelect(p)} aria-current={p.id === activeId ? "true" : undefined}>
                  <span className="name">
                    <b>
                      {p.current && <IconLocate size={14} style={{ verticalAlign: -2, marginRight: 4 }} aria-label="Your location" />}
                      {p.name}{p.id === activeId ? " ·" : ""}
                    </b>
                    <span>
                      {s ? (s.bestStart ? `Best ${fmtTime(s.bestStart, s.timezone ?? p.timezone ?? null)}` : lv!.label) : "Loading…"}
                      {s && s.cloudCover !== null ? ` · ${s.cloudCover}% cloud` : ""}
                    </span>
                  </span>
                  {lv && <span className="chip" style={{ ["--level" as string]: lv.color }}>{lv.label}</span>}
                  <span className="score-sm" style={{ color: lv?.color }}>{s ? s.score : ""}</span>
                </button>
                {editing && places.length > 1 && (
                  <button className="icon-btn" aria-label={`Remove ${p.name}`} onClick={() => onRemove(p.id)}><IconClose size={18} /></button>
                )}
              </div>
            );
          })}
      </section>

      <section className="card">
        <div className="card-head"><h2>Add a place</h2></div>
        <div style={{ display: "flex", gap: 10 }}>
          <label htmlFor="place-search" style={{ position: "absolute", left: -9999 }}>Search places</label>
          <input
            id="place-search"
            className="search"
            placeholder={mode === "demo" ? "Filter suggestions" : "Search any city, e.g. Tromsø, 漠河, Reykjavík"}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoComplete="off"
          />
          <button className="icon-btn" style={{ width: 48, height: 48, borderRadius: 14, flex: "none" }} onClick={onLocate} disabled={locating} aria-label="Use my location"><IconLocate /></button>
        </div>
        {!places.some((p) => p.current) && (
          <button className="place-row" onClick={onLocate} disabled={locating}>
            <span className="name">
              <b>{locating ? "Finding your location…" : "Use my location"}</b>
              <span>Forecast for exactly where you are</span>
            </span>
            <IconLocate size={20} />
          </button>
        )}
        {locateError && <p className="faint" style={{ marginTop: 10 }}>{locateError}</p>}
        <div style={{ marginTop: 6 }}>
          {searching && <p className="faint" style={{ padding: "10px 0" }}>Searching…</p>}
          {suggestions.map((p) => (
            <button key={p.id} className="place-row" onClick={() => { onAdd(p); setQuery(""); }} disabled={saved.has(p.id)}>
              <span className="name"><b>{p.name}</b><span>{p.region}</span></span>
              <IconPlus size={20} />
            </button>
          ))}
          {!searching && suggestions.length === 0 && <p className="faint" style={{ padding: "10px 0" }}>No matches.</p>}
        </div>
      </section>
    </>
  );
}
