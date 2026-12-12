"use client";
import { useEffect, useRef } from "react";
import { onAppearanceChange } from "@/lib/theme";

/* Generative "flowing strands" background — thousands of fine hair-like lines that follow a noise
   field and glow along a sweeping wave. Drawn once on a canvas (re-drawn on resize / theme change). */

function makeNoise(seed: number) {
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const perm = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  const p = new Uint8Array(512);
  for (let i = 0; i < 512; i++) p[i] = perm[i & 255];
  const grad = (h: number, x: number, y: number) => {
    switch (h & 7) {
      case 0: return x + y; case 1: return -x + y; case 2: return x - y; case 3: return -x - y;
      case 4: return x; case 5: return -x; case 6: return y; default: return -y;
    }
  };
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  const lerp = (a: number, b: number, t: number) => a + t * (b - a);
  return (x: number, y: number) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const X = xi & 255, Y = yi & 255;
    x -= xi; y -= yi;
    const u = fade(x), v = fade(y);
    const a = p[X] + Y, b = p[X + 1] + Y;
    return lerp(lerp(grad(p[a], x, y), grad(p[b], x - 1, y), u), lerp(grad(p[a + 1], x, y - 1), grad(p[b + 1], x - 1, y - 1), u), v);
  };
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.trim().replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function draw(canvas: HTMLCanvasElement) {
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  const W = window.innerWidth, H = window.innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  canvas.style.width = W + "px";
  canvas.style.height = H + "px";
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const css = getComputedStyle(document.documentElement);
  const bg = css.getPropertyValue("--bg").trim() || "#0a0302";
  const lo = hexToRgb(css.getPropertyValue("--strand-lo") || "#4a0d05");
  const hi = hexToRgb(css.getPropertyValue("--strand-hi") || "#ff6a2b");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const noise = makeNoise(7);
  let seed = 12345;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // The glowing "ridge" the strands bunch up along — a slow double wave across the screen.
  const ridge = (x: number) => H * (0.6 + 0.14 * Math.sin((x / W) * Math.PI * 1.5 + 0.4) - 0.07 * Math.sin((x / W) * Math.PI * 3.3 + 1.2));

  const BUCKETS = 10;
  const paths = Array.from({ length: BUCKETS }, () => new Path2D());
  const count = Math.min(16000, Math.round((W * H) / 70));
  for (let i = 0; i < count; i++) {
    let x = rnd() * W * 1.15 - W * 0.075;
    let y = rnd() * H * 1.3 - H * 0.15;
    const r = ridge(x);
    const d1 = (y - r) / (H * 0.2);
    const d2 = (y - (r - H * 0.42)) / (H * 0.14);
    let I = Math.exp(-d1 * d1) + 0.55 * Math.exp(-d2 * d2) + 0.12 * rnd();
    // Dark, quiet top-left (where headings and text sit); the glow sweeps in from the lower right.
    const mx = Math.max(0, Math.min(1, (x / W - 0.4) / 0.42));
    const my = Math.max(0, Math.min(1, 0.35 + y / H));
    const m = mx * my;
    I *= 0.06 + 0.94 * m * m;
    I = Math.max(0, Math.min(0.999, I));
    const path = paths[Math.floor(I * BUCKETS)];
    const steps = 26 + Math.floor(rnd() * 46);
    const len = 2.4 + rnd() * 1.4;
    path.moveTo(x, y);
    for (let s = 0; s < steps; s++) {
      const n = noise(x * 0.0016, y * 0.0016);
      const lean = 0.75 * Math.cos((x / W) * Math.PI * 1.5 + 0.4);
      const a = -Math.PI / 2 + lean + n * 1.5 + 0.08 * Math.sin(y * 0.02);
      x += Math.cos(a) * len;
      y += Math.sin(a) * len;
      path.lineTo(x, y);
    }
  }
  ctx.lineCap = "round";
  for (let b = 0; b < BUCKETS; b++) {
    const t = b / (BUCKETS - 1);
    const c = lo.map((v, k) => Math.round(v + (hi[k] - v) * Math.pow(t, 1.15)));
    ctx.strokeStyle = `rgba(${c[0]},${c[1]},${c[2]},${(0.05 + 0.6 * Math.pow(t, 1.3)).toFixed(3)})`;
    ctx.lineWidth = 0.55 + 0.35 * t;
    ctx.stroke(paths[b]);
  }
}

export function FlowField() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let timer = 0;
    let lastW = window.innerWidth;
    const render = () => {
      const run = () => draw(canvas);
      if ("requestIdleCallback" in window) (window as Window & { requestIdleCallback: (cb: () => void) => number }).requestIdleCallback(run);
      else setTimeout(run, 0);
    };
    render();
    const onResize = () => {
      // Mobile browsers resize on scroll (address bar) — only redraw on real width changes or big height jumps.
      if (Math.abs(window.innerWidth - lastW) < 2 && Math.abs(window.innerHeight * Math.min(window.devicePixelRatio || 1, 1.5) - canvas.height) < 160) return;
      lastW = window.innerWidth;
      clearTimeout(timer);
      timer = window.setTimeout(render, 250);
    };
    window.addEventListener("resize", onResize);
    const off = onAppearanceChange(() => requestAnimationFrame(render));
    return () => { window.removeEventListener("resize", onResize); off(); clearTimeout(timer); };
  }, []);
  return (
    <>
      <canvas ref={ref} aria-hidden className="pointer-events-none fixed inset-0 -z-10" />
      {/* Readability veil: darker toward the top-left where headings and content start. */}
      <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 bg-[radial-gradient(120%_90%_at_0%_0%,color-mix(in_oklab,var(--bg)_88%,transparent)_0%,color-mix(in_oklab,var(--bg)_55%,transparent)_45%,transparent_80%)]" />
    </>
  );
}
