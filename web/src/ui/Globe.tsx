import { decodeGrid, OVATION_WIDTH, type Snapshot } from "@aurora/core";
import { geoCircle, geoDistance, geoGraticule10, geoOrthographic, geoPath, type GeoPermissibleObjects } from "d3-geo";
import { useEffect, useMemo, useRef } from "react";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import land110 from "world-atlas/land-110m.json";

const land = feature(land110 as unknown as Topology, (land110 as unknown as Topology).objects.land as GeometryCollection);

/** Approximate subsolar point (declination and hour angle; ±1° is plenty here). */
function subsolar(date: Date): [number, number] {
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  const doy = (date.getTime() - start) / 86_400_000;
  const decl = 23.44 * Math.sin(((2 * Math.PI) / 365) * (doy - 81));
  const hours = date.getUTCHours() + date.getUTCMinutes() / 60;
  return [-(hours - 12) * 15, decl];
}

function auroraColor(p: number): string {
  if (p >= 50) return "255, 122, 184";
  if (p >= 30) return "185, 162, 255";
  if (p >= 12) return "124, 247, 196";
  return "47, 213, 154";
}

/**
 * Orthographic globe with the OVATION aurora oval, the night side and the place.
 * Drag to rotate. A 2D stand-in for the native 3D globe planned for the apps.
 */
export function Globe({ snapshot, lat, lon }: { snapshot: Snapshot; lat: number; lon: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const rotation = useRef<[number, number]>([0, 0]);
  const cells = useMemo(() => {
    if (!snapshot.ovation) return [];
    const grid = decodeGrid(snapshot.ovation.grid);
    const out: { lon: number; lat: number; p: number }[] = [];
    grid.forEach((p, i) => {
      if (p < 3) return;
      const la = Math.floor(i / OVATION_WIDTH) - 90;
      const lo = i % OVATION_WIDTH;
      out.push({ lon: lo > 180 ? lo - 360 : lo, lat: la, p });
    });
    return out;
  }, [snapshot]);

  useEffect(() => {
    const tilt = lat >= 0 ? Math.min(78, Math.max(lat + 12, 50)) : Math.max(-78, Math.min(lat - 12, -50));
    rotation.current = [-lon, -tilt];
  }, [lat, lon]);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    let size = 0;
    const projection = geoOrthographic().clipAngle(90).precision(0.5);
    const path = geoPath(projection, ctx);
    const graticule = geoGraticule10();
    const [sunLon, sunLat] = subsolar(new Date());
    const nightCenter: [number, number] = [sunLon + 180, -sunLat];
    const nights = [90, 96, 102].map((r) => geoCircle().center(nightCenter).radius(r)());

    let frame = 0;
    const draw = () => {
      frame = 0;
      const r = size / 2 - 6;
      projection.translate([size / 2, size / 2]).scale(r).rotate(rotation.current);
      ctx.clearRect(0, 0, size, size);

      // Atmosphere glow
      const glow = ctx.createRadialGradient(size / 2, size / 2, r * 0.9, size / 2, size / 2, r * 1.06);
      glow.addColorStop(0, "rgba(124,247,196,0.10)");
      glow.addColorStop(1, "rgba(124,247,196,0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, size, size);

      ctx.beginPath();
      path({ type: "Sphere" } as GeoPermissibleObjects);
      const ocean = ctx.createRadialGradient(size * 0.4, size * 0.35, r * 0.1, size / 2, size / 2, r);
      ocean.addColorStop(0, "#13203a");
      ocean.addColorStop(1, "#070c18");
      ctx.fillStyle = ocean;
      ctx.fill();

      ctx.beginPath();
      path(graticule);
      ctx.strokeStyle = "rgba(255,255,255,0.05)";
      ctx.lineWidth = 0.6;
      ctx.stroke();

      ctx.beginPath();
      path(land);
      ctx.fillStyle = "#1f2b42";
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.12)";
      ctx.lineWidth = 0.5;
      ctx.stroke();

      for (const n of nights) {
        ctx.beginPath();
        path(n);
        ctx.fillStyle = "rgba(2,4,10,0.28)";
        ctx.fill();
      }

      // Aurora
      const center: [number, number] = [-rotation.current[0], -rotation.current[1]];
      const dot = Math.max(1.6, r * 0.022);
      ctx.globalCompositeOperation = "lighter";
      for (const c of cells) {
        if (geoDistance([c.lon, c.lat], center) > Math.PI / 2 - 0.02) continue;
        const pt = projection([c.lon, c.lat]);
        if (!pt) continue;
        ctx.fillStyle = `rgba(${auroraColor(c.p)}, ${Math.min(0.85, 0.12 + c.p / 45)})`;
        ctx.beginPath();
        ctx.arc(pt[0], pt[1], dot, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalCompositeOperation = "source-over";

      // The place
      if (geoDistance([lon, lat], center) < Math.PI / 2) {
        const pt = projection([lon, lat]);
        if (pt) {
          ctx.beginPath();
          ctx.arc(pt[0], pt[1], 9, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(255,255,255,0.18)";
          ctx.fill();
          ctx.beginPath();
          ctx.arc(pt[0], pt[1], 4, 0, Math.PI * 2);
          ctx.fillStyle = "#fff";
          ctx.fill();
        }
      }
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(draw);
    };
    const resize = () => {
      size = canvas.clientWidth;
      canvas.width = size * dpr;
      canvas.height = size * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      schedule();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    let dragging: { x: number; y: number; rot: [number, number] } | null = null;
    const down = (e: PointerEvent) => {
      dragging = { x: e.clientX, y: e.clientY, rot: [...rotation.current] };
      canvas.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (!dragging) return;
      const k = 180 / Math.max(200, size);
      rotation.current = [
        dragging.rot[0] + (e.clientX - dragging.x) * k,
        Math.max(-90, Math.min(90, dragging.rot[1] - (e.clientY - dragging.y) * k)),
      ];
      schedule();
    };
    const up = () => (dragging = null);
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);
    return () => {
      ro.disconnect();
      if (frame) cancelAnimationFrame(frame);
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("pointercancel", up);
    };
  }, [cells, lat, lon]);

  return (
    <div className="globe-wrap">
      <canvas ref={ref} role="img" aria-label="Globe showing the current aurora oval, the night side of Earth and your location. Drag to rotate." />
    </div>
  );
}
