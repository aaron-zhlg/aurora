import { decodeGrid, OVATION_WIDTH, type Snapshot } from "@aurora/core";
import { geoEquirectangular, geoGraticule10, geoOrthographic, geoPath, type GeoPermissibleObjects } from "d3-geo";
import { useEffect, useMemo, useRef } from "react";
import { feature, mesh } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import land110 from "world-atlas/land-110m.json";

const topo = land110 as unknown as Topology;
const land = feature(topo, topo.objects.land as GeometryCollection);
const coast = mesh(topo, topo.objects.land as GeometryCollection);

const RAD = Math.PI / 180;
const OVATION_ROWS = 181;

/** Approximate subsolar point (declination and hour angle; ±1° is plenty here). */
function subsolar(date: Date): [number, number] {
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  const doy = (date.getTime() - start) / 86_400_000;
  const decl = 23.44 * Math.sin(((2 * Math.PI) / 365) * (doy - 81));
  const hours = date.getUTCHours() + date.getUTCMinutes() / 60;
  return [-(hours - 12) * 15, decl];
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Land as a 0–255 equirectangular mask, rasterised once. */
const MASK_W = 1024;
const MASK_H = 512;
let maskCache: Uint8Array | null = null;
function landMask(): Uint8Array {
  if (maskCache) return maskCache;
  const c = document.createElement("canvas");
  c.width = MASK_W;
  c.height = MASK_H;
  const ctx = c.getContext("2d")!;
  const proj = geoEquirectangular().scale(MASK_W / (2 * Math.PI)).translate([MASK_W / 2, MASK_H / 2]);
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  geoPath(proj, ctx)(land);
  ctx.fill();
  const rgba = ctx.getImageData(0, 0, MASK_W, MASK_H).data;
  maskCache = new Uint8Array(MASK_W * MASK_H);
  for (let i = 0; i < maskCache.length; i++) maskCache[i] = rgba[i * 4]!;
  return maskCache;
}

/** Aurora colour by OVATION probability, matching the legend: green → mint → violet → pink. */
const STOPS: [number, [number, number, number]][] = [
  [0, [47, 213, 154]],
  [12, [70, 230, 170]],
  [30, [124, 247, 196]],
  [50, [185, 162, 255]],
  [70, [255, 122, 184]],
];
const RAMP = Array.from({ length: 101 }, (_, p) => {
  let i = 0;
  while (i < STOPS.length - 2 && p > STOPS[i + 1]![0]) i++;
  const [p0, c0] = STOPS[i]!;
  const [p1, c1] = STOPS[i + 1]!;
  const t = Math.min(1, Math.max(0, (p - p0) / (p1 - p0)));
  return c0.map((v, k) => v + (c1[k]! - v) * t) as [number, number, number];
});
/** Visibility of the glow: weak ovals (≈10 %) show clearly but don't saturate. */
const alphaFor = (p: number) => (p <= 1 ? 0 : Math.min(1, smooth(1, 4, p) * ((p - 1) / 32) ** 0.6));

/**
 * A 1° grid softened so its cells read as a diffuse field rather than blocks:
 * 3×3 box passes, widened in longitude toward the poles (where 1° of longitude
 * shrinks to nothing and would otherwise show as radial spikes).
 */
function softGrid(raw: Uint8Array, passes = 2): Float32Array {
  const W = OVATION_WIDTH;
  const reach = Array.from({ length: OVATION_ROWS }, (_, y) => Math.min(45, Math.round(1 / Math.max(0.02, Math.cos(((y - 90) * Math.PI) / 180)))));
  let a = Float32Array.from(raw);
  for (let pass = 0; pass < passes; pass++) {
    // Longitude, with a running sum over the row (wrapping).
    const b = new Float32Array(a.length);
    for (let y = 0; y < OVATION_ROWS; y++) {
      const k = reach[y]!;
      const row = y * W;
      let sum = 0;
      for (let dx = -k; dx <= k; dx++) sum += a[row + ((dx + W) % W)]!;
      for (let x = 0; x < W; x++) {
        b[row + x] = sum / (2 * k + 1);
        sum += a[row + ((x + k + 1) % W)]! - a[row + ((x - k + W) % W)]!;
      }
    }
    // Latitude.
    const c = new Float32Array(a.length);
    for (let y = 0; y < OVATION_ROWS; y++) {
      for (let x = 0; x < W; x++) {
        let sum = 0;
        let n = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= OVATION_ROWS) continue;
          sum += b[yy * W + x]!;
          n++;
        }
        c[y * W + x] = sum / n;
      }
    }
    a = c;
  }
  return a;
}

interface Scene {
  grid: Float32Array | null;
  /** Total cloud cover, 0–100, same grid layout. */
  clouds: Float32Array | null;
  mask: Uint8Array;
  sun: [number, number, number];
}

/**
 * Per-pixel render of the visible hemisphere: land and ocean, a soft day/night
 * terminator through twilight, sphere shading, and the aurora as a continuous glow.
 * `res` is the bitmap size in pixels; the caller scales it onto the canvas.
 */
function renderSphere(img: ImageData, res: number, centerLon: number, centerLat: number, s: Scene) {
  const data = img.data;
  const l0 = centerLon * RAD;
  const p0 = centerLat * RAD;
  const cl = Math.cos(l0), sl = Math.sin(l0), cp = Math.cos(p0), sp = Math.sin(p0);
  // View basis: C toward the viewer, E right (east), N up (north).
  const Cx = cp * cl, Cy = cp * sl, Cz = sp;
  const Ex = -sl, Ey = cl;
  const Nx = -sp * cl, Ny = -sp * sl, Nz = cp;
  const [Sx, Sy, Sz] = s.sun;
  const { grid, mask, clouds } = s;
  const half = res / 2;

  for (let py = 0; py < res; py++) {
    const y = (half - py - 0.5) / half;
    for (let px = 0; px < res; px++) {
      const o = (py * res + px) * 4;
      const x = (px + 0.5 - half) / half;
      const rr = x * x + y * y;
      if (rr >= 1) {
        data[o + 3] = 0;
        continue;
      }
      const z = Math.sqrt(1 - rr);
      const wx = z * Cx + x * Ex + y * Nx;
      const wy = z * Cy + x * Ey + y * Ny;
      const wz = z * Cz + y * Nz;
      const lat = Math.asin(wz) / RAD;
      const lon = Math.atan2(wy, wx) / RAD;

      // Land, bilinear for smooth coasts.
      const u = ((lon + 180) / 360) * MASK_W - 0.5;
      const v = ((90 - lat) / 180) * MASK_H - 0.5;
      const u0 = Math.floor(u), v0 = Math.max(0, Math.floor(v));
      const fu = u - u0, fv = v - v0;
      const ua = (u0 + MASK_W) % MASK_W, ub = (u0 + 1) % MASK_W;
      const va = Math.min(MASK_H - 1, v0), vb = Math.min(MASK_H - 1, v0 + 1);
      const m =
        ((mask[va * MASK_W + ua]! * (1 - fu) + mask[va * MASK_W + ub]! * fu) * (1 - fv) +
          (mask[vb * MASK_W + ua]! * (1 - fu) + mask[vb * MASK_W + ub]! * fu) * fv) / 255;

      // Daylight: full above +6°, none below −12° (end of nautical twilight).
      const day = smooth(-0.21, 0.1, wx * Sx + wy * Sy + wz * Sz);
      // Night: deep navy sea, slate land. Day: muted blue sea, grey-blue land.
      let r = (8 + 22 * day) * (1 - m) + (26 + 44 * day) * m;
      let g = (13 + 34 * day) * (1 - m) + (36 + 50 * day) * m;
      let b = (26 + 62 * day) * (1 - m) + (56 + 58 * day) * m;
      // Sphere shading and a faint rim.
      const shade = 0.45 + 0.55 * z;
      r *= shade; g *= shade; b *= shade;

      // Clouds: white by day, moonlit grey by night, so they read on the dark side too.
      if (clouds) {
        const gx = lon < 0 ? lon + 360 : lon;
        const gy = lat + 90;
        const x0 = Math.floor(gx), y0 = Math.floor(gy);
        const fx = gx - x0, fy = gy - y0;
        const xa = x0 % OVATION_WIDTH, xb = (x0 + 1) % OVATION_WIDTH;
        const ya = Math.min(OVATION_ROWS - 1, y0), yb = Math.min(OVATION_ROWS - 1, y0 + 1);
        const c =
          (clouds[ya * OVATION_WIDTH + xa]! * (1 - fx) + clouds[ya * OVATION_WIDTH + xb]! * fx) * (1 - fy) +
          (clouds[yb * OVATION_WIDTH + xa]! * (1 - fx) + clouds[yb * OVATION_WIDTH + xb]! * fx) * fy;
        // Partly cloudy skies stay see-through; only solid overcast goes opaque.
        const o = smooth(25, 100, c) * (0.38 + 0.3 * day) * (0.6 + 0.4 * z);
        if (o > 0.005) {
          const cr = 70 + 150 * day, cg = 80 + 146 * day, cb = 102 + 134 * day;
          r = r * (1 - o) + cr * o;
          g = g * (1 - o) + cg * o;
          b = b * (1 - o) + cb * o;
        }
      }

      if (grid) {
        const gx = lon < 0 ? lon + 360 : lon;
        const gy = lat + 90;
        const x0 = Math.floor(gx), y0 = Math.floor(gy);
        const fx = gx - x0, fy = gy - y0;
        const xa = x0 % OVATION_WIDTH, xb = (x0 + 1) % OVATION_WIDTH;
        const ya = Math.min(OVATION_ROWS - 1, y0), yb = Math.min(OVATION_ROWS - 1, y0 + 1);
        const p =
          (grid[ya * OVATION_WIDTH + xa]! * (1 - fx) + grid[ya * OVATION_WIDTH + xb]! * fx) * (1 - fy) +
          (grid[yb * OVATION_WIDTH + xa]! * (1 - fx) + grid[yb * OVATION_WIDTH + xb]! * fx) * fy;
        if (p > 1) {
          // Fainter in daylight, where it can't be seen; kept so the whole oval reads.
          const a = alphaFor(p) * (1 - 0.45 * day) * (0.65 + 0.35 * z);
          const c = RAMP[Math.min(100, Math.round(p))]!;
          r += c[0] * a; g += c[1] * a; b += c[2] * a;
        }
      }

      // Antialiased edge.
      const edge = Math.min(1, (1 - Math.sqrt(rr)) * half * 1.5);
      data[o] = r > 255 ? 255 : r;
      data[o + 1] = g > 255 ? 255 : g;
      data[o + 2] = b > 255 ? 255 : b;
      data[o + 3] = 255 * edge;
    }
  }
}

/**
 * Orthographic globe with the live OVATION aurora oval, day and night, and the place.
 * Drag to rotate. A 2D stand-in for the native 3D globe planned for the apps.
 */
export function Globe({ snapshot, clouds, lat, lon }: { snapshot: Snapshot; clouds?: Uint8Array | null; lat: number; lon: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const rotation = useRef<[number, number]>([0, 0]);
  const grid = useMemo(() => (snapshot.ovation ? softGrid(decodeGrid(snapshot.ovation.grid)) : null), [snapshot]);
  const cloudField = useMemo(() => (clouds ? softGrid(clouds, 1) : null), [clouds]);

  useEffect(() => {
    // Look from above the nearer pole, so the place and its oval are both in view.
    const tilt = lat >= 0 ? Math.min(75, Math.max(lat + 15, 45)) : Math.max(-75, Math.min(lat - 15, -45));
    rotation.current = [-lon, -tilt];
  }, [lat, lon]);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const [sunLon, sunLat] = subsolar(new Date());
    const scene: Scene = {
      grid,
      clouds: cloudField,
      mask: landMask(),
      sun: [Math.cos(sunLat * RAD) * Math.cos(sunLon * RAD), Math.cos(sunLat * RAD) * Math.sin(sunLon * RAD), Math.sin(sunLat * RAD)],
    };
    const projection = geoOrthographic().clipAngle(90).precision(0.3);
    const path = geoPath(projection, ctx);
    const graticule = geoGraticule10();
    const off = document.createElement("canvas");
    const offCtx = off.getContext("2d")!;

    let size = 0;
    let frame = 0;
    let dragging: { x: number; y: number; rot: [number, number] } | null = null;
    let settle = 0;

    const draw = () => {
      frame = 0;
      if (!size) return;
      const pad = Math.round(size * 0.06);
      const r = size / 2 - pad;
      const cx = size / 2;
      // Full resolution at rest; lighter while dragging.
      const res = Math.round(Math.min(dragging ? 240 : 720, 2 * r * (dragging ? 1 : dpr)));
      if (off.width !== res) {
        off.width = res;
        off.height = res;
      }
      const img = offCtx.createImageData(res, res);
      const [lam, phi] = rotation.current;
      renderSphere(img, res, -lam, -phi, scene);
      offCtx.putImageData(img, 0, 0);

      ctx.clearRect(0, 0, size, size);

      // Atmosphere: a thin halo just outside the limb.
      const halo = ctx.createRadialGradient(cx, cx, r * 0.98, cx, cx, r * 1.09);
      halo.addColorStop(0, "rgba(110,170,255,0.22)");
      halo.addColorStop(0.35, "rgba(90,150,255,0.08)");
      halo.addColorStop(1, "rgba(90,150,255,0)");
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cx, r * 1.09, 0, Math.PI * 2);
      ctx.fill();

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(off, cx - r, cx - r, 2 * r, 2 * r);

      projection.translate([cx, cx]).scale(r).rotate(rotation.current);
      ctx.beginPath();
      path(graticule);
      ctx.strokeStyle = "rgba(255,255,255,0.045)";
      ctx.lineWidth = 0.6;
      ctx.stroke();
      ctx.beginPath();
      path(coast as GeoPermissibleObjects);
      ctx.strokeStyle = "rgba(190,210,255,0.22)";
      ctx.lineWidth = 0.6;
      ctx.stroke();

      // Inner rim light.
      const rim = ctx.createRadialGradient(cx, cx, r * 0.82, cx, cx, r);
      rim.addColorStop(0, "rgba(120,170,255,0)");
      rim.addColorStop(1, "rgba(120,170,255,0.10)");
      ctx.fillStyle = rim;
      ctx.beginPath();
      ctx.arc(cx, cx, r, 0, Math.PI * 2);
      ctx.fill();

      // The place, if it's on the visible side.
      const pt = projection([lon, lat]);
      const center = projection.invert?.([cx, cx]);
      const visible = pt && center && Math.cos(lat * RAD) * Math.cos(center[1] * RAD) * Math.cos((lon - center[0]) * RAD) + Math.sin(lat * RAD) * Math.sin(center[1] * RAD) > 0;
      if (pt && visible) {
        ctx.beginPath();
        ctx.arc(pt[0], pt[1], 11, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(255,255,255,0.12)";
        ctx.fill();
        ctx.beginPath();
        ctx.arc(pt[0], pt[1], 6.5, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(255,255,255,0.9)";
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(pt[0], pt[1], 2.5, 0, Math.PI * 2);
        ctx.fillStyle = "#fff";
        ctx.fill();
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
    const up = () => {
      if (!dragging) return;
      dragging = null;
      // Re-render sharp once the globe is still.
      clearTimeout(settle);
      settle = window.setTimeout(schedule, 60);
    };
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);
    return () => {
      ro.disconnect();
      clearTimeout(settle);
      if (frame) cancelAnimationFrame(frame);
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("pointercancel", up);
    };
  }, [grid, cloudField, lat, lon]);

  return (
    <div className="globe-wrap">
      <canvas ref={ref} role="img" aria-label={`Globe showing the current aurora oval${clouds ? ", cloud cover" : ""}, day and night on Earth, and your location. Drag to rotate.`} />
    </div>
  );
}
