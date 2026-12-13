import { useEffect, useRef } from "react";

/**
 * The hero picture: aurora curtains whose brightness and colour follow tonight's
 * verdict. Quiet nights show a faint glow; good nights show bright, moving rays.
 */
export function AuroraSky({ intensity, hue = "green" }: { intensity: number; hue?: "green" | "amber" | "slate" }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0;
    let h = 0;
    const stars: { x: number; y: number; r: number; p: number }[] = [];
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    const resize = () => {
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      stars.length = 0;
      for (let i = 0; i < Math.round((w * h) / 2200); i++) {
        stars.push({ x: Math.random() * w, y: Math.random() * h * 0.85, r: Math.random() * 1.1 + 0.2, p: Math.random() * 6.28 });
      }
    };
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();

    const palettes = {
      green: ["124, 247, 196", "185, 162, 255"],
      amber: ["124, 247, 196", "255, 207, 122"],
      slate: ["120, 160, 170", "110, 120, 160"],
    } as const;
    const [low, high] = palettes[hue];
    const curtains = [
      { base: 0.62, amp: 0.07, freq: 0.006, speed: 0.12, phase: 0, height: 0.42, alpha: 1 },
      { base: 0.52, amp: 0.05, freq: 0.009, speed: -0.09, phase: 2, height: 0.34, alpha: 0.7 },
      { base: 0.7, amp: 0.04, freq: 0.012, speed: 0.07, phase: 4, height: 0.28, alpha: 0.5 },
    ];
    const level = Math.max(0.12, Math.min(1, intensity));

    let raf = 0;
    let last = 0;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (now - last < 33) return; // ~30 fps is plenty
      last = now;
      const t = now / 1000;
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, "#04060c");
      sky.addColorStop(1, "#071019");
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      for (const s of stars) {
        ctx.globalAlpha = 0.35 + 0.35 * Math.sin(t * 1.3 + s.p);
        ctx.fillStyle = "#dfe8ff";
        ctx.fillRect(s.x, s.y, s.r, s.r);
      }

      ctx.globalCompositeOperation = "lighter";
      for (const c of curtains) {
        const step = 3;
        for (let x = -10; x < w + 10; x += step) {
          const y = h * (c.base + c.amp * Math.sin(x * c.freq + t * c.speed + c.phase) + 0.02 * Math.sin(x * 0.031 + t * 0.6));
          const ray = h * c.height * (0.55 + 0.45 * Math.sin(x * 0.045 + t * 0.9 + c.phase) * Math.sin(x * 0.013 - t * 0.4));
          const flicker = 0.55 + 0.45 * Math.sin(x * 0.11 + t * (2 + c.phase * 0.2));
          const a = level * c.alpha * flicker * 0.16;
          const g = ctx.createLinearGradient(0, y, 0, y - ray);
          g.addColorStop(0, `rgba(${low}, 0)`);
          g.addColorStop(0.06, `rgba(${low}, ${a * 1.6})`);
          g.addColorStop(0.55, `rgba(${low}, ${a * 0.6})`);
          g.addColorStop(1, `rgba(${high}, 0)`);
          ctx.globalAlpha = 1;
          ctx.fillStyle = g;
          ctx.fillRect(x, y - ray, step + 1, ray + 6);
        }
      }
      ctx.globalAlpha = 1;
      if (reduce) cancelAnimationFrame(raf);
    };
    raf = requestAnimationFrame(draw);
    const onVis = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) raf = requestAnimationFrame(draw);
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [intensity, hue]);

  return <canvas ref={ref} aria-hidden="true" />;
}
