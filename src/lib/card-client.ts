"use client";
import type { LeadInput, ScannedContact } from "./types";
import { parseVCards } from "./import-parse";

/* ═══════════════════════ Image helpers ═══════════════════════ */

async function loadBitmap(src: File | string): Promise<CanvasImageSource & { width: number; height: number }> {
  if (src instanceof File) {
    try {
      return await createImageBitmap(src);
    } catch {
      /* fall through to <img> decoding */
    }
  }
  const url = src instanceof File ? URL.createObjectURL(src) : src;
  const img = new Image();
  img.src = url;
  // Not img.decode(): that can hang while the tab is in the background.
  await new Promise<void>((ok, bad) => { if (img.complete && img.naturalWidth) ok(); else { img.onload = () => ok(); img.onerror = () => bad(new Error('This photo could not be opened')); } });
  if (src instanceof File) URL.revokeObjectURL(url);
  return img;
}

function draw(img: CanvasImageSource & { width: number; height: number }, maxSide: number) {
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return { canvas, ctx };
}

/** Resize + JPEG-compress a photo in the browser. */
export async function compressImage(file: File, maxSide = 1800, quality = 0.88): Promise<string> {
  const { canvas } = draw(await loadBitmap(file), maxSide);
  return canvas.toDataURL("image/jpeg", quality);
}

/** Small copy of the card photo for storage (kept well under database document limits). */
export async function storageCopy(dataUrl: string): Promise<string> {
  const img = await loadBitmap(dataUrl);
  for (const [side, q] of [[1000, 0.7], [800, 0.6], [640, 0.55]] as const) {
    const out = draw(img, side).canvas.toDataURL("image/jpeg", q);
    if (out.length < 200_000) return out;
  }
  return draw(img, 520).canvas.toDataURL("image/jpeg", 0.5);
}

/* ─────────── Photo clean-up for OCR ───────────
   Phone photos have a desk around the card, shadows, dark cards with light text and cards held
   sideways. Tesseract reads clean, black-on-white, upright text far better (and much faster),
   so we: find the card and crop to it → turn it grey → make the text dark on light → even out
   shadows → work out which way up the text runs. */

type Gray = { w: number; h: number; g: Uint8ClampedArray };

function grayOf(img: CanvasImageSource, sx: number, sy: number, sw: number, sh: number, w: number, h: number): Gray {
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  const g = new Uint8ClampedArray(w * h);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = (px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114) | 0;
  return { w, h, g };
}

/** Otsu's threshold: the grey level that best splits the picture into "ink" and "paper". */
function otsu(g: Uint8ClampedArray): number {
  const hist = new Float64Array(256);
  for (const v of g) hist[v]++;
  let sum = 0;
  for (let v = 0; v < 256; v++) sum += v * hist[v];
  let sumB = 0, wB = 0, best = 0, t = 128;
  for (let v = 0; v < 256; v++) {
    wB += hist[v];
    if (!wB) continue;
    const wF = g.length - wB;
    if (!wF) break;
    sumB += v * hist[v];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) { best = between; t = v; }
  }
  return t;
}

/**
 * Finds the card in a photo: the biggest solid, roughly rectangular light (or dark) patch that is
 * clearly smaller than the whole picture. Returns its box as fractions of the photo, or null when
 * the photo is already just the card (or the card can't be told apart from the table).
 */
type Spans = { x0: Int32Array; x1: Int32Array; y0: Int32Array; y1: Int32Array };
function findCard(a: Gray): { x: number; y: number; w: number; h: number; spans: Spans } | null {
  const { w, h, g } = a;
  const t = otsu(g);
  const label = new Int32Array(w * h);
  const stack = new Int32Array(w * h);
  let best: { score: number; box: { x: number; y: number; w: number; h: number }; spans: Spans } | null = null;
  let next = 0;
  for (const bright of [true, false]) {
    label.fill(0);
    for (let start = 0; start < g.length; start++) {
      if (label[start] || (g[start] > t) !== bright) continue;
      next++;
      let sp = 0, area = 0, x0 = w, y0 = h, x1 = 0, y1 = 0;
      stack[sp++] = start; label[start] = next;
      while (sp) {
        const p = stack[--sp], x = p % w, y = (p / w) | 0;
        area++;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        const nb = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1];
        for (const q of nb) if (q >= 0 && !label[q] && (g[q] > t) === bright) { label[q] = next; stack[sp++] = q; }
      }
      const bw = x1 - x0 + 1, bh = y1 - y0 + 1, boxArea = bw * bh;
      const frac = boxArea / (w * h), fill = area / boxArea;
      const borders = +(x0 === 0) + +(y0 === 0) + +(x1 === w - 1) + +(y1 === h - 1);
      if (frac < 0.12 || frac > 0.9 || fill < 0.6 || borders > 2 || bw < w * 0.3 && bh < h * 0.3) continue;
      const score = boxArea * fill;
      if (best && score <= best.score) continue;
      // Outline: first/last card pixel in every row and column.
      const spans: Spans = { x0: new Int32Array(h).fill(w), x1: new Int32Array(h).fill(-1), y0: new Int32Array(w).fill(h), y1: new Int32Array(w).fill(-1) };
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (label[y * w + x] === next) {
        if (x < spans.x0[y]) spans.x0[y] = x; if (x > spans.x1[y]) spans.x1[y] = x;
        if (y < spans.y0[x]) spans.y0[x] = y; if (y > spans.y1[x]) spans.y1[x] = y;
      }
      best = { spans, score, box: { x: x0 / w, y: y0 / h, w: bw / w, h: bh / h } };
    }
  }
  if (!best) return null;
  // A little margin so text at the card's edge isn't clipped.
  const m = 0.025, b = best.box;
  const x = Math.max(0, b.x - m), y = Math.max(0, b.y - m);
  return { x, y, w: Math.min(1 - x, b.w + 2 * m), h: Math.min(1 - y, b.h + 2 * m), spans: best.spans };
}

/** Whitens isolated dots far smaller than any letter or full stop; they slow the engine badly. */
function removeSpecks(g: Uint8ClampedArray, w: number, h: number) {
  const seen = new Uint8Array(g.length);
  const minArea = Math.max(6, Math.round((Math.max(w, h) / 2000) ** 2 * 14));
  const stack: number[] = [];
  for (let s = 0; s < g.length; s++) {
    if (seen[s] || g[s] >= 200) continue;
    const blob: number[] = [];
    let area = 0;
    seen[s] = 1; stack.push(s);
    while (stack.length) {
      const p = stack.pop()!, x = p % w;
      area++;
      if (area < minArea) blob.push(p);
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (q >= 0 && q < g.length && !seen[q] && g[q] < 200) { seen[q] = 1; stack.push(q); }
    }
    if (area < minArea) for (const p of blob) g[p] = 255;
  }
}

/**
 * Erases solid round/square icons (phone, mail, globe, pin…). The engine reads them as letters and
 * glues the name on their left to the number on their right. An icon is a solid, squarish blob
 * that stands alone; a letter of that size always has similar-sized neighbours beside it.
 */
function removeIcons(g: Uint8ClampedArray, w: number, h: number) {
  const L = Math.max(w, h), label = new Int32Array(g.length), stack: number[] = [];
  type Blob = { id: number; x0: number; y0: number; x1: number; y1: number; area: number };
  const blobs: Blob[] = [];
  for (let s = 0; s < g.length; s++) {
    if (label[s] || g[s] >= 150) continue;
    const b: Blob = { id: blobs.length + 1, x0: w, y0: h, x1: 0, y1: 0, area: 0 };
    label[s] = b.id; stack.push(s);
    while (stack.length) {
      const p = stack.pop()!, x = p % w, y = (p / w) | 0;
      b.area++;
      if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (q >= 0 && q < g.length && !label[q] && g[q] < 150) { label[q] = b.id; stack.push(q); }
    }
    blobs.push(b);
  }
  const W = (b: Blob) => b.x1 - b.x0 + 1, H = (b: Blob) => b.y1 - b.y0 + 1;
  const big = blobs.filter((b) => Math.max(W(b), H(b)) > L * 0.012);
  // First pick everything icon-shaped, then spare those with a real letter beside them
  // (icons are often stacked close together, so other icons don't count as letters).
  const icons = new Set<Blob>();
  for (const b of big) {
    const bw = W(b), bh = H(b), ratio = bw / bh;
    if (Math.min(bw, bh) < L * 0.02 || Math.max(bw, bh) > L * 0.12 || ratio < 0.78 || ratio > 1.28 || b.area < bw * bh * 0.5) continue;
    // Outline must be a full disc or box: wide in the middle rows AND columns, with no bites taken out.
    let span = 0;
    for (let y = b.y0; y <= b.y1; y++) {
      let a = -1, z = -1;
      for (let x = b.x0; x <= b.x1; x++) if (label[y * w + x] === b.id) { if (a < 0) a = x; z = x; }
      if (a >= 0) span += z - a + 1;
    }
    if (span >= bw * bh * 0.74 && b.area >= span * 0.74) icons.add(b); // bold letters are at most ~72% ink
  }
  for (const b of icons) {
    // Beside it (either reading direction — the card may be sideways), is there a similar-sized letter?
    const near = (o: Blob, across: boolean) => {
      const [a0, a1, o0, o1, c0, c1, d0, d1] = across ? [b.x0, b.x1, o.x0, o.x1, b.y0, b.y1, o.y0, o.y1] : [b.y0, b.y1, o.y0, o.y1, b.x0, b.x1, o.x0, o.x1];
      const size = c1 - c0, gap = Math.max(o0 - a1, a0 - o1), overlap = Math.min(c1, d1) - Math.max(c0, d0);
      // Letters sit very close together; stacked icons leave a clear gap.
      return gap < size * (icons.has(o) ? 0.22 : 0.45) && d1 - d0 > size * 0.45 && d1 - d0 < size * 2.2 && overlap > Math.min(size, d1 - d0) * 0.6;
    };
    if (big.some((o) => o !== b && (near(o, true) || near(o, false)))) continue;
    for (let y = Math.max(0, b.y0 - 2); y <= Math.min(h - 1, b.y1 + 2); y++) for (let x = Math.max(0, b.x0 - 2); x <= Math.min(w - 1, b.x1 + 2); x++) g[y * w + x] = 255;
  }
}

/** Camera grain: how much nearby pixels typically differ (mostly plain paper, so text hardly counts). */
function isGrainy({ w, g }: Gray): boolean {
  const hist = new Uint32Array(256);
  let n = 0;
  for (let i = 0; i + 3 < g.length; i += 7) if (i % w < w - 3) { hist[Math.abs(g[i] - g[i + 3])]++; n++; }
  let v = 0;
  for (let acc = 0; v < 255 && (acc += hist[v]) < n / 2; v++);
  return v >= 2;
}

/** Dark-on-light, shadow-free grey image of the card. */
function cleanUp(src: Gray, strong = isGrainy(src)): Gray {
  const { w, h } = src;
  // Grainy photo → light 3×3 smoothing. Skipped on clean photos, where it would wear away thin print.
  const g = new Uint8ClampedArray(src.g);
  if (strong) for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, a = src.g;
    g[i] = (4 * a[i] + 2 * (a[i - 1] + a[i + 1] + a[i - w] + a[i + w]) + a[i - w - 1] + a[i - w + 1] + a[i + w - 1] + a[i + w + 1]) / 16;
  }
  // Light text on a dark card → flip it, so text is always the dark minority.
  const t = otsu(g);
  let dark = 0;
  for (const v of g) if (v <= t) dark++;
  if (dark > g.length * 0.55) for (let i = 0; i < g.length; i++) g[i] = 255 - g[i];
  // Even out shadows / uneven light: estimate the paper brightness in blocks (block max ignores
  // the text), smooth it, and divide it out so the paper becomes white everywhere.
  const bs = Math.max(12, Math.round(Math.max(w, h) / 45));
  const bw = Math.ceil(w / bs), bh = Math.ceil(h / bs);
  const bg = new Float32Array(bw * bh);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    let mx = 0;
    for (let y = by * bs; y < Math.min(h, (by + 1) * bs); y += 2) for (let x = bx * bs; x < Math.min(w, (bx + 1) * bs); x += 2) { const v = g[y * w + x]; if (v > mx) mx = v; }
    bg[by * bw + bx] = mx;
  }
  const sm = new Float32Array(bw * bh);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    let s = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const yy = by + dy, xx = bx + dx;
      if (yy >= 0 && yy < bh && xx >= 0 && xx < bw) { s += bg[yy * bw + xx]; n++; }
    }
    sm[by * bw + bx] = Math.max(s / n, bg[by * bw + bx] * 0.85);
  }
  const out = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) {
    const fy = Math.min(bh - 1, Math.max(0, y / bs - 0.5)), y0 = Math.floor(fy), y1 = Math.min(bh - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(bw - 1, Math.max(0, x / bs - 0.5)), x0 = Math.floor(fx), x1 = Math.min(bw - 1, x0 + 1), tx = fx - x0;
      const b = (sm[y0 * bw + x0] * (1 - tx) + sm[y0 * bw + x1] * tx) * (1 - ty) + (sm[y1 * bw + x0] * (1 - tx) + sm[y1 * bw + x1] * tx) * ty;
      out[y * w + x] = (g[y * w + x] * 255) / Math.max(40, b);
    }
  }
  // Stretch so the darkest 1% is black and the paper is white.
  const hist = new Uint32Array(256);
  for (const v of out) hist[v]++;
  let lo = 0, acc = 0;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > out.length * 0.01) { lo = v; break; } }
  const hi = strong ? 215 : 240, range = Math.max(20, hi - lo);
  for (let i = 0; i < out.length; i++) out[i] = ((out[i] - lo) * 255) / range;
  removeSpecks(out, w, h);
  removeIcons(out, w, h);
  return { w, h, g: out };
}

/**
 * Which way do the text lines run, and how tilted are they? Seen along the lines, text gives a
 * strong ink/gap/ink stripe pattern, so we try small tilts both ways and keep the sharpest.
 * dir: "h" (upright or upside down), "v" (sideways), null (can't tell). tilt: degrees to undo.
 */
function textDirection(a: Gray): { dir: "h" | "v" | null; tiltH: number; tiltV: number } {
  const { w, h, g } = a;
  const ink: number[] = [];
  for (let i = 0; i < g.length; i++) if (g[i] < 128) ink.push(i);
  const stripe = (deg: number, vertical: boolean) => {
    const t = Math.tan((deg * Math.PI) / 180), across = vertical ? h : w, along = vertical ? w : h;
    const pad = Math.ceil(Math.abs(t) * across) + 1, n = along + 2 * pad;
    const p = new Float64Array(n);
    for (const i of ink) { const x = i % w, y = (i / w) | 0; p[Math.round((vertical ? x + y * t : y - x * t) + pad)]++; }
    // Compare each row with the average around it: keeps line-sized stripes, ignores page layout.
    const sum = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) sum[i + 1] = sum[i] + p[i];
    const avg = (i: number, r: number) => { const lo = Math.max(0, i - r), hi = Math.min(n, i + r + 1); return (sum[hi] - sum[lo]) / (hi - lo); };
    const R = Math.max(4, Math.round(along / 12));
    let dev = 0;
    for (let i = 0; i < n; i++) dev += (avg(i, 1) - avg(i, R)) ** 2;
    return ink.length ? (dev * along) / ink.length ** 2 : 0;
  };
  const search = (vertical: boolean) => {
    let best = { deg: 0, s: stripe(0, vertical) * 1.02 };
    for (let d = -14; d <= 14; d += 1) { const s = stripe(d, vertical); if (s > best.s) best = { deg: d, s }; }
    for (let d = best.deg - 0.75, end = best.deg + 0.75; d <= end; d += 0.25) { const s = stripe(d, vertical); if (s > best.s) best = { deg: d, s }; }
    return best;
  };
  const H = search(false), V = search(true);
  return { dir: H.s > V.s * 1.3 ? "h" : V.s > H.s * 1.3 ? "v" : null, tiltH: H.deg, tiltV: V.deg };
}

/** Draws the cleaned card, turned by `deg` (quarter turns plus the small tilt correction). */
function grayToCanvas(a: Gray, deg: number): HTMLCanvasElement {
  const src = document.createElement("canvas");
  src.width = a.w; src.height = a.h;
  const sctx = src.getContext("2d")!;
  const id = sctx.createImageData(a.w, a.h);
  for (let i = 0, j = 0; j < a.g.length; i += 4, j++) { id.data[i] = id.data[i + 1] = id.data[i + 2] = a.g[j]; id.data[i + 3] = 255; }
  sctx.putImageData(id, 0, 0);
  if (!deg) return src;
  const rad = (deg * Math.PI) / 180, cos = Math.abs(Math.cos(rad)), sin = Math.abs(Math.sin(rad));
  const out = document.createElement("canvas");
  out.width = Math.round(a.w * cos + a.h * sin); out.height = Math.round(a.w * sin + a.h * cos);
  const ctx = out.getContext("2d")!;
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, out.width, out.height);
  ctx.imageSmoothingQuality = "high";
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate(rad);
  ctx.drawImage(src, -a.w / 2, -a.h / 2);
  return out;
}

/** Cropped, cleaned, grey card image plus the turns worth trying (tilt already included). */
async function prepareCard(dataUrl: string, crop = true, strong?: boolean) {
  const img = await loadBitmap(dataUrl);
  const W = img.width, H = img.height;
  const k = Math.min(1, 480 / Math.max(W, H));
  const aw = Math.round(W * k), ah = Math.round(H * k);
  const box = crop ? findCard(grayOf(img, 0, 0, W, H, aw, ah)) : null;
  const sx = box ? box.x * W : 0, sy = box ? box.y * H : 0, sw = box ? box.w * W : W, sh = box ? box.h * H : H;
  // Work at ~2000px on the long side: big enough for small print, small enough to stay quick.
  const scale = Math.min(2.5, 2000 / Math.max(sw, sh));
  const gray = grayOf(img, sx, sy, sw, sh, Math.round(sw * scale), Math.round(sh * scale));
  if (box) {
    // Paint everything outside the card in the card's own paper colour, so the desk disappears.
    const { spans } = box, { w, h, g } = gray, inside = new Uint8Array(w * h), hist = new Uint32Array(256);
    const ax = Array.from({ length: w }, (_, x) => Math.min(aw - 1, Math.floor((sx + x / scale) * k)));
    let n = 0;
    for (let y = 0; y < h; y++) {
      const ay = Math.min(ah - 1, Math.floor((sy + y / scale) * k));
      for (let x = 0; x < w; x++) {
        const cx = ax[x];
        if (cx > spans.x0[ay] + 1 && cx < spans.x1[ay] - 1 && ay > spans.y0[cx] + 1 && ay < spans.y1[cx] - 1) { inside[y * w + x] = 1; hist[g[y * w + x]]++; n++; }
      }
    }
    let paper = 0;
    for (let acc = 0; paper < 255 && (acc += hist[paper]) < n / 2; paper++);
    for (let i = 0; i < g.length; i++) if (!inside[i]) g[i] = paper;
  }
  const card = cleanUp(gray, strong);
  // Direction and tilt are measured on a small copy (fast).
  const s = Math.min(1, 700 / Math.max(card.w, card.h));
  const small = grayOf(grayToCanvas(card, 0), 0, 0, card.w, card.h, Math.max(1, Math.round(card.w * s)), Math.max(1, Math.round(card.h * s)));
  const { dir, tiltH, tiltV } = textDirection(small);
  const turns = dir === "h" ? [-tiltH, 180 - tiltH] : dir === "v" ? [90 - tiltV, 270 - tiltV] : [-tiltH, 90 - tiltV, 270 - tiltV, 180 - tiltH];
  return { card, dir, turns, cropped: !!box };
}

/* ═══════════════════════ QR codes (vCard / MECARD on cards) ═══════════════════════ */

/** Looks for a QR code on the cleaned card. (On a raw, grainy photo this search can take minutes.) */
async function readQr(card: HTMLCanvasElement): Promise<string | null> {
  const { default: jsQR } = await import("jsqr");
  const W = card.width, H = card.height, stopAt = performance.now() + 1500;
  // The whole card at two sizes, then zoomed-in quarters for small codes in a corner.
  const views = [[0, 0, 1, 800], [0, 0, 1, 1200], [0, 0, 0.6, 1000], [0.4, 0, 0.6, 1000], [0, 0.4, 0.6, 1000], [0.4, 0.4, 0.6, 1000]];
  for (const [fx, fy, part, side] of views) {
    if (performance.now() > stopAt) break;
    const k = side / (Math.max(W, H) * part);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(W * part * k); canvas.height = Math.round(H * part * k);
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(card, W * fx, H * fy, W * part, H * part, 0, 0, canvas.width, canvas.height);
    const d = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const hit = jsQR(d.data, d.width, d.height, { inversionAttempts: "attemptBoth" })?.data;
    if (hit) return hit;
  }
  return null;
}

function contactFromQr(text: string): ScannedContact | null {
  const base: ScannedContact = { name: "", title: "", company: "", emails: [], phones: [], website: "", address: "", city: "", notes: "", lines: [], method: "qr" };
  if (/BEGIN:VCARD/i.test(text)) {
    const v: LeadInput | undefined = parseVCards(text)[0];
    if (!v) return null;
    return {
      ...base,
      name: v.name ?? "", title: v.title ?? "", company: v.company ?? "",
      emails: v.email ? [v.email] : [], phones: [v.phone, v.altPhone].filter((x): x is string => !!x),
      website: v.website ?? "", address: v.address ?? "", city: v.city ?? "", notes: v.notes ?? "",
      lines: text.split(/\r?\n/).filter((l) => !/^(BEGIN|END|VERSION)/i.test(l)).map((l) => l.replace(/^[^:]*:/, "").replace(/;+/g, " ").trim()).filter(Boolean),
    };
  }
  if (/^MECARD:/i.test(text)) {
    const get = (k: string) => [...text.matchAll(new RegExp(`${k}:([^;]*)`, "gi"))].map((m) => m[1].replace(/\\:/g, ":").trim()).filter(Boolean);
    const n = get("N")[0] ?? "";
    return {
      ...base,
      name: n.includes(",") ? n.split(",").reverse().join(" ").trim() : n,
      company: get("ORG")[0] ?? "", emails: get("EMAIL"), phones: get("TEL"), website: get("URL")[0] ?? "",
      address: get("ADR")[0] ?? "", notes: get("NOTE")[0] ?? "", lines: text.slice(7).split(";").filter(Boolean),
    };
  }
  return null;
}

/* ═══════════════════════ OCR (Tesseract, runs on the device) ═══════════════════════ */

type OcrWorker = { setParameters(p: object): Promise<unknown>; recognize(img: string, options?: object, output?: object): Promise<{ data: { text: string; confidence: number; blocks?: unknown } }>; terminate(): Promise<unknown> };
let workerPromise: Promise<OcrWorker> | null = null;
let progressCb: ((p: number) => void) | undefined;

function ocrWorker() {
  workerPromise ??= (async () => {
    const { createWorker } = await import("tesseract.js");
    // All engine files ship with the app (public/ocr) — nothing is fetched from third parties.
    const base = new URL("ocr/", document.baseURI).href;
    const w = await createWorker("eng", 1, {
      // Loaded straight from the app's own files (no blob: worker), so the wrapper can find its neighbours.
      workerPath: base + "sampark-ocr-worker.js",
      workerBlobURL: false,
      corePath: base,
      langPath: base.replace(/\/$/, ""),
      cacheMethod: "none",
      logger: (m: { status: string; progress: number }) => {
        if (m.status === "recognizing text") progressCb?.(0.15 + m.progress * 0.85);
        else if (m.status.startsWith("load")) progressCb?.(Math.min(0.15, m.progress * 0.15));
      },
    });
    // The library's default treats the picture as one block of text; cards need automatic layout.
    await (w as unknown as OcrWorker).setParameters({ tessedit_pageseg_mode: "3" });
    return w as unknown as OcrWorker;
  })().catch((e) => {
    workerPromise = null;
    throw e;
  });
  return workerPromise;
}

// Cards are read one at a time through a single reusable engine.
let queue: Promise<unknown> = Promise.resolve();

/** One line of text as the engine saw it, with letter height (names are usually the biggest text). */
export interface OcrLine { text: string; h: number; conf: number; box?: Box }

type Box = { x0: number; y0: number; x1: number; y1: number };
type OcrWord = { text: string; confidence: number; bbox: Box };
type OcrBlocks = { paragraphs: { lines: { words: OcrWord[] }[] }[] }[];

const median = (xs: number[]) => { const a = [...xs].sort((x, y) => x - y); return a.length ? a[a.length >> 1] : 0; };

/**
 * Turns the engine's word boxes into clean lines. Card layouts put text in columns (name on the
 * left, phone on the right…); the engine often glues those into one line, so we split wherever the
 * gap between two words is far wider than a normal space. Icon blobs read as "[=]", "&", "@" are dropped.
 */
function linesFromBlocks(blocks: OcrBlocks | null | undefined): OcrLine[] {
  const out: OcrLine[] = [];
  for (const block of blocks ?? []) for (const para of block.paragraphs ?? []) for (const line of para.lines ?? []) {
    const words = (line.words ?? []).filter((w) => w.text.trim());
    if (!words.length) continue;
    const h = median(words.map((w) => w.bbox.y1 - w.bbox.y0)) || 1;
    let seg: OcrWord[] = [];
    const flush = () => {
      // Drop low-confidence junk at both ends of a segment (icons, specks, logo marks).
      const junk = (w: OcrWord) => w.confidence < 45 && (w.text.replace(/[^A-Za-z0-9]/g, "").length <= 2 || /[[\]{}|=<>]/.test(w.text));
      while (seg.length && junk(seg[0])) seg.shift();
      while (seg.length && junk(seg[seg.length - 1])) seg.pop();
      if (seg.length) {
        out.push({
          text: seg.map((w) => w.text).join(" "),
          h: median(seg.map((w) => w.bbox.y1 - w.bbox.y0)),
          conf: seg.reduce((a, w) => a + w.confidence, 0) / seg.length,
          box: { x0: Math.min(...seg.map((w) => w.bbox.x0)), y0: Math.min(...seg.map((w) => w.bbox.y0)), x1: Math.max(...seg.map((w) => w.bbox.x1)), y1: Math.max(...seg.map((w) => w.bbox.y1)) },
        });
      }
      seg = [];
    };
    for (const [i, w] of words.entries()) {
      if (i > 0 && w.bbox.x0 - words[i - 1].bbox.x1 > Math.max(1.6 * h, 24)) flush();
      seg.push(w);
    }
    flush();
  }
  return out;
}

export async function readBusinessCard(dataUrl: string, onProgress?: (p: number) => void): Promise<ScannedContact> {
  const prepared = await prepareCard(dataUrl);
  const qr = await readQr(grayToCanvas(prepared.card, 0)).catch(() => null);
  const fromQr = qr ? contactFromQr(qr) : null;
  if (fromQr && (fromQr.name || fromQr.phones.length || fromQr.emails.length)) return fromQr;

  const job = queue.then(async () => {
    const worker = await ocrWorker();
    type Read = { parsed: ScannedContact; score: number; meta: OcrLine[]; url: string; confidence: number };
    const fillGaps = (a: Read, b: Read): Read => {
      const p = a.parsed, q = b.parsed;
      return { ...a, parsed: { ...p, name: p.name || q.name, title: p.title || q.title, company: p.company || q.company, emails: p.emails.length ? p.emails : q.emails, phones: p.phones.length ? p.phones : q.phones, website: p.website || q.website, address: p.address || q.address, city: p.city || q.city } };
    };
    // Small print sharing a row with big print (phone beside the name) comes out garbled.
    // Read such low-confidence pieces again on their own and keep whichever reading is surer.
    const rereadWeak = async (r: Read): Promise<Read> => {
      const weak = r.meta.filter((l) => l.box && l.conf < 78 && l.box.x1 - l.box.x0 > 4 * (l.box.y1 - l.box.y0) && l.box.y1 - l.box.y0 > 12)
        .sort((a, b) => a.conf - b.conf).slice(0, 6);
      if (!weak.length || r.confidence < 40) return r;
      const fixed = new Map<OcrLine, OcrLine>();
      await worker.setParameters({ tessedit_pageseg_mode: "7" }); // "this is one line of text"
      try {
        for (const l of weak) {
          const b = l.box!, pad = 10;
          const { data } = await worker.recognize(r.url, { rectangle: { left: Math.max(0, b.x0 - pad), top: Math.max(0, b.y0 - pad), width: b.x1 - b.x0 + 2 * pad, height: b.y1 - b.y0 + 2 * pad } }, { text: true });
          const text = data.text.replace(/\s+/g, " ").trim();
          if (text && data.confidence > l.conf) fixed.set(l, { ...l, text, conf: data.confidence });
        }
      } finally { await worker.setParameters({ tessedit_pageseg_mode: "3" }); }
      if (!fixed.size) return r;
      const meta = r.meta.map((l) => fixed.get(l) ?? l);
      const parsed = parseCardText(meta.map((l) => l.text).join("\n"), meta);
      const score = readScore(parsed, r.confidence);
      return score >= r.score ? { ...r, parsed, score, meta } : r;
    };
    const readAll = async (crop: boolean, from: number, to: number) => {
      const { card, turns, cropped } = crop ? prepared : await prepareCard(dataUrl, false);
      let best: Read | null = null;
      for (const [i, deg] of turns.entries()) {
        // The first way round fills most of the bar; extra turns (rarely needed) creep to the end.
        const a = i ? from + (to - from) * (0.7 + (0.3 * (i - 1)) / (turns.length - 1)) : from;
        const b = i ? from + (to - from) * (0.7 + (0.3 * i) / (turns.length - 1)) : from + (to - from) * 0.7;
        progressCb = onProgress && ((p: number) => onProgress(a + (b - a) * p));
        const url = grayToCanvas(card, deg).toDataURL("image/png");
        const { data } = await worker.recognize(url, {}, { text: true, blocks: true });
        const meta = linesFromBlocks((data as { blocks?: OcrBlocks | null }).blocks);
        const parsed = parseCardText(meta.length ? meta.map((l) => l.text).join("\n") : data.text, meta.length ? meta : undefined);
        const score = readScore(parsed, data.confidence);
        if (!best || score > best.score) best = { parsed, score, meta, url, confidence: data.confidence };
        if (isGoodRead(parsed, data.confidence)) break;
      }
      let out = await rereadWeak(best!);
      const c = out.parsed;
      // Something important missing → look again for scattered bits of text and fill the gaps.
      if (out.confidence >= 40 && !(c.name && c.emails.length && c.phones.length)) {
        await worker.setParameters({ tessedit_pageseg_mode: "11" });
        try {
          const { data } = await worker.recognize(out.url, {}, { text: true, blocks: true });
          const meta = linesFromBlocks((data as { blocks?: OcrBlocks | null }).blocks);
          if (meta.length) out = fillGaps(out, { ...out, parsed: parseCardText(meta.map((l) => l.text).join("\n"), meta) });
        } finally { await worker.setParameters({ tessedit_pageseg_mode: "3" }); }
      }
      return { best: out, cropped };
    };
    const first = await readAll(true, 0, 1);
    let best = first.best;
    // Contact details can sit on a coloured strip that isn't part of the main card area: when the
    // phone or email is missing, read the whole photo too and fill the gaps from it.
    if (first.cropped && !(best.parsed.emails.length && best.parsed.phones.length)) {
      const whole = (await readAll(false, 0.7, 1)).best;
      best = whole.score > best.score ? fillGaps(whole, best) : fillGaps(best, whole);
    }
    const parsed = best.parsed;
    if (qr && !fromQr) {
      const wa = /^https?:\/\/(?:api\.whatsapp\.com\/send\?phone=|wa\.me\/)\+?(\d{10,13})\b/i.exec(qr)?.[1];
      if (wa) { if (!parsed.phones.some((p) => p.replace(/\D/g, "").endsWith(wa.slice(-10)))) parsed.phones.push("+" + wa); }
      else if (/^https?:\/\//i.test(qr) && !/wa\.me|whatsapp\.com/i.test(qr) && !parsed.website) parsed.website = qr;
      else if (/^(tel:|\+?\d[\d\s-]{8,})/i.test(qr)) parsed.phones = [...new Set([qr.replace(/^tel:/i, ""), ...parsed.phones])];
      else if (/^mailto:/i.test(qr)) parsed.emails = [...new Set([qr.slice(7).split("?")[0].toLowerCase(), ...parsed.emails])];
    }
    return parsed;
  });
  queue = job.catch(() => undefined);
  return job;
}

/** How useful an OCR pass was: contact details matter most, then a name, then engine confidence. */
function readScore(c: ScannedContact, confidence: number) {
  return (c.emails.length ? 40 : 0) + (c.phones.length ? 30 : 0) + (c.name ? 15 : 0) + (c.company ? 8 : 0) + (c.title ? 5 : 0) + confidence * 0.4;
}
const isGoodRead = (c: ScannedContact, confidence: number) => (c.emails.length > 0 || c.phones.length > 0) && !!c.name && confidence >= 55;

/* ═══════════════════════ Text → fields ═══════════════════════ */

const TITLE_WORDS = /\b(manager|director|ceo|cto|cfo|coo|cmo|founder|co-founder|cofounder|owner|head|lead|officer|executive|engineer|consultant|president|partner|principal|doctor|administrator|admin|supervisor|coordinator|incharge|in-charge|proprietor|chairman|chairperson|secretary|hr|sales|marketing|operations|vp|avp|vice|associate|analyst|specialist|nurse|teacher|professor|superintendent|dean|matron|physician|surgeon|chief|general manager|gm|md|trustee|commandant|inspector|safety|ehs|hse|facility|facilities|purchase|procurement|representative|advisor|architect|developer|designer|accountant|auditor|counsel|advocate|trainer|instructor|medical officer)\b/i;
const COMPANY_WORDS = /\b(pvt|private|ltd|limited|llp|inc|corp|corporation|company|co\.|industries|solutions|services|technologies|tech|enterprises|group|hospital|hospitals|clinic|school|college|university|institute|foundation|trust|associates|consultants|systems|labs|pharma|healthcare|international|global|india|society|academy|hotel|traders|agency|exports|works)\b/i;
const CITIES = /\b(mumbai|navi mumbai|thane|pune|delhi|new delhi|gurgaon|gurugram|noida|bengaluru|bangalore|chennai|hyderabad|kolkata|ahmedabad|surat|vadodara|jaipur|lucknow|kanpur|nagpur|indore|bhopal|patna|chandigarh|kochi|coimbatore|nashik|aurangabad|goa|panaji|visakhapatnam|vijayawada|mysuru|mysore|ludhiana|amritsar|rajkot|bhubaneswar|guwahati|dehradun|raipur|ranchi|kalyan|vasai|virar|panvel|mangalore|mangaluru|trivandrum|thiruvananthapuram|madurai|udaipur|jodhpur|agra|varanasi)\b/i;
const ADDRESS_WORDS = /\b(road|rd\.?|street|st\.|nagar|marg|floor|flr|building|bldg|sector|plot|near|opp\.?|lane|park|tower|complex|chowk|wing|shop|office no|plaza|society|soc\.?|apartment|apt|apts|house|colony|layout|cross|main|phase|estate|midc|area|highway|chambers|centre|center|mall|market|bazar|bazaar|peth|wadi|village|taluka|dist\.?|district|block|unit|suite|gate|circle|junction|east|west|\(e\)|\(w\))\b/i;
const ACRONYMS = new Set(["CEO", "CTO", "CFO", "COO", "CMO", "MD", "GM", "HR", "VP", "AVP", "EHS", "HSE", "IT", "AED", "CPR", "BLS", "ACLS", "QA", "QC", "ICU", "PR", "MH", "LLP", "PVT", "LTD", "DGM", "AGM", "R&D", "MBBS", "CA", "CS", "HOD", "MIDC"]);

/** "FOUNDER&CEO" → "Founder & CEO"; leaves mixed-case text as printed. */
const smartCase = (s: string) => {
  s = s.replace(/\s*&\s*/g, " & ").replace(/\s{2,}/g, " ").trim();
  if (!(s === s.toUpperCase() && /[A-Z]/.test(s))) return s;
  return s.split(" ").map((w) => (ACRONYMS.has(w.replace(/[.,]/g, "")) ? w : w.toLowerCase().replace(/(^|[-'(])([a-z])/g, (_m, a, b) => a + b.toUpperCase()))).join(" ");
};

/** Strip icon remnants and stray symbols that OCR puts at the start/end of lines. */
const cleanLine = (l: string) =>
  l
    .replace(/[|_~`©®™•«»]+/g, " ")
    .replace(/^(?:\s*(?:[^\w\s+(]+|[A-Za-z]{1,2}[\])}=:;]+|\[[^\]]{0,3}\]|\(\w?\)|[&@]))+\s+/, "")
    .replace(/(?:\s+(?:[^\w\s.)]+|\[[^\]]{0,3}\]|[A-Za-z]{1,2}[\])}=:;|]+))+$/, "")
    .replace(/\s{2,}/g, " ")
    .trim();

const lev = (a: string, b: string) => {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
};

// Common words in Indian business domains — lets "thinkhealth.in" become "Think Health".
const DOMAIN_WORDS = "think health healthcare care safety safe tech techno solutions solution systems system india indian global medical medi med medics pharma hospital hospitals labs lab infra foods food group services service consulting consultants digital energy power motors steel life sciences bio smart green blue star sun sky net soft ware info data cloud fire first aid secure security build builders home homes clinic clinics dental eye heart city metro prime apex alpha one max pro plus world international enterprises industries trading traders export exports school academy institute edu learn learning auto agro chem chemicals engineering engineers works logistics travel tours hotel hotels realty estate finance capital bank insurance media design studio aed cpr buy shop store mart mall rescue emergency training trainings skills kids care well wellness fit fitness united national royal new modern super shree shri sai om jai ganesh lakshmi krishna".split(" ");
const DOMAIN_ACRONYMS = new Set(["aed", "cpr", "it", "hr", "ai"]);
function prettyDomain(domain: string): string {
  const d = domain.toLowerCase();
  const cap = (w: string) => (DOMAIN_ACRONYMS.has(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1));
  // Longest-match segmentation; only used if the whole name splits into known words.
  const memo = new Map<number, string[] | null>();
  const seg = (i: number): string[] | null => {
    if (i === d.length) return [];
    if (memo.has(i)) return memo.get(i)!;
    let res: string[] | null = null;
    for (let j = d.length; j > i && !res; j--) {
      const w = d.slice(i, j);
      if (DOMAIN_WORDS.includes(w)) { const rest = seg(j); if (rest) res = [w, ...rest]; }
    }
    memo.set(i, res);
    return res;
  };
  const words = seg(0);
  return words && words.length > 1 ? words.map(cap).join(" ") : cap(d);
}

/** Heuristic parser for raw OCR text of a business card. `meta` (letter sizes) sharpens the name pick. */
export function parseCardText(text: string, meta?: OcrLine[]): ScannedContact {
  const raw = meta ?? text.split(/\n/).map((t) => ({ text: t, h: 0, conf: 80 }));
  const info = raw
    // "sneha. joshi@x.in" / "www. x.in": the engine sometimes adds a space after a dot.
    .map((l) => ({ ...l, text: l.text.replace(/([A-Za-z0-9]{2,})\. (?=[A-Za-z0-9._-]+ ?@)/g, "$1.").replace(/\bwww\. ?/gi, "www.").replace(/^(\W*[A-Za-z0-9-]{4,}) (com|in|org|net)$/, "$1.$2") }))
    .flatMap((l) => {
      // Columns glued together ("Sumit A Shah IC] +91 98231 01908") → split before the phone/email.
      const m = /(\+?\d[\d\s().-]{8,}\d|[A-Za-z0-9._%+-]+\s?@)/.exec(l.text);
      const head = m && m.index > 0 ? cleanLine(l.text.slice(0, m.index)) : "";
      return head.replace(/[^A-Za-z]/g, "").length >= 3 && !/\b(tel|ph|phone|mob|mobile|cell|email|e-mail|mail|fax|off|office)\b\W*$/i.test(head)
        ? [{ ...l, text: head }, { ...l, text: l.text.slice(m!.index) }]
        : [l];
    })
    .map((l) => ({ ...l, text: cleanLine(l.text) }))
    .filter((l) => l.text.replace(/[^A-Za-z0-9]/g, "").length > 1);
  const lines = info.map((l) => l.text);
  const all = lines.join("\n");

  // Emails — also when OCR turned the last dot into a space ("name@company in").
  let emails = [...new Set((all.match(/[A-Za-z0-9._%+-]+ ?@ ?[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*(?:\.| )(?:co\.in|org\.in|[A-Za-z]{2,})\b/g) ?? [])
    .map((e) => e.replace(/\s?@\s?/, "@").replace(/\s(?=[A-Za-z.]+$)/, ".").replace(/\s/g, "").replace(/\.$/, "").toLowerCase())
    .filter((e) => /@[^@]+\.[a-z]{2,}$/.test(e)))];
  // Split on separators cards use between numbers BEFORE matching, so two numbers on a line stay separate.
  const phones = [...new Set(
    lines
      .join("\n")
      .split(/\n|\s{2,}|[|,/;]/)
      .flatMap((chunk) => chunk.replace(/^\s*(?:m|mob|mobile|ph|phone|tel|t|o|off|cell|w|whatsapp)\s*[:.]?\s*/i, "").match(/\+?\(?\d[\d\s().-]{7,17}\d/g) ?? [])
      // A full Indian mobile number followed by a stray digit or two is an icon misread ("98765 01234 2").
      .map((p) => p.trim().replace(/^((?:\+?91[\s-]*|0)?[6-9](?:[\s-]*\d){9})\s+\d{1,2}$/, "$1"))
      .filter((p) => { const n = p.replace(/\D/g, "").length; return n >= 10 && n <= 13; }),
  )].sort((a, b) => Number(/^(\+91[\s-]?)?[6-9]\d{4}/.test(b.replace(/[^\d+]/g, ""))) - Number(/^(\+91[\s-]?)?[6-9]\d{4}/.test(a.replace(/[^\d+]/g, ""))));

  // Websites: anything domain-like that is not part of an email address.
  const sites = [...new Set(
    lines.flatMap((l) => [...l.matchAll(/(?<![@\w.])(?:https?:\/\/)?(?:www\.)?[A-Za-z0-9-]{2,}\.(?:com|in|co\.in|org|net|io|co|org\.in|biz|info|health|care)\b(?:\/\S*)?(?![@\w])/gi)].map((m) => m[0]))
      .filter((w) => !lines.some((l) => l.includes("@ " + w))),
  )];
  const website = sites[0] ?? "";
  const siteDomain = (w: string) => w.replace(/^(https?:\/\/)?(www\.)?/i, "").split("/")[0].toLowerCase();
  // OCR slips one letter in an email domain ("thinkheatth.in") — fix it when the printed website is a near match.
  if (sites.length) {
    // "name@ thinkheaith" (ending lost) → complete it from the printed website.
    for (const m of all.matchAll(/([A-Za-z0-9._%+-]{2,}) ?@ ?([A-Za-z0-9-]{4,})/g)) {
      const user = m[1].toLowerCase();
      if (emails.some((e) => e.startsWith(user + "@"))) continue;
      const dom = sites.map(siteDomain).find((sd) => lev(sd.split(".")[0], m[2].toLowerCase()) <= 2);
      if (dom) emails.push(`${user}@${dom}`);
    }
    emails = emails.map((e) => {
      const [user, dom] = e.split("@");
      const close = sites.map(siteDomain).find((sd) => sd !== dom && Math.abs(sd.length - dom.length) <= 2 && lev(sd, dom) <= 2);
      // …unless the email's own domain is made of real words ("thinkhealth") and the website isn't ("thunkhealth").
      const real = (d: string) => prettyDomain(d.split(".")[0]).includes(" ");
      return close && !(real(dom) && !real(close)) ? `${user}@${close}` : e;
    });
  }

  const isContact = (l: string) => /@|www\.|https?:|\d{5,}|\+\d|\.com\b|\.in\b/i.test(l);
  // Real words, not OCR noise like "3 (ls oy" or "CECE".
  const wordy = (l: string) => {
    const letters = l.replace(/[^A-Za-z]/g, "").length;
    return letters >= 3 && letters / l.replace(/\s/g, "").length >= 0.7;
  };
  const candidates = info.filter((l) => !isContact(l.text) && wordy(l.text));
  const cand = candidates.map((l) => l.text);

  const titleLike = (l: string) => TITLE_WORDS.test(l) && l.split(" ").length <= 7;
  const title = cand.find((l) => titleLike(l) && !COMPANY_WORDS.test(l)) ?? cand.find(titleLike) ?? "";

  const mainDomain = siteDomain(emails.find((e) => !/gmail|yahoo|outlook|hotmail|rediff|icloud|ymail|live\./i.test(e))?.split("@")[1] || website).split(".")[0];

  let company = cand.find((l) => COMPANY_WORDS.test(l) && l !== title && !ADDRESS_WORDS.test(l)) ?? "";

  const nameLike = (l: string) =>
    l !== title && l !== company &&
    /^(dr\.?|mr\.?|mrs\.?|ms\.?|er\.?|ca\.?|adv\.?|prof\.?|capt\.?|col\.?)?\s*[A-Za-z.'\s-]{3,40}$/i.test(l) &&
    l.split(/\s+/).length >= 2 && l.split(/\s+/).length <= 5 &&
    l.split(/\s+/).filter((w) => w.replace(/[^A-Za-z]/g, "").length >= 2).length >= 2 &&
    !COMPANY_WORDS.test(l) && !TITLE_WORDS.test(l.replace(/^dr\.?\s/i, "")) && !CITIES.test(l) && !ADDRESS_WORDS.test(l);

  // Score every possible name: biggest text, matches the email (ananya.rao@ / sshah@), not the logo/domain.
  const emailUsers = emails.map((e) => e.split("@")[0].toLowerCase()).filter((u) => !/^(info|sales|contact|admin|office|hello|support|enquir|care|mail)/.test(u));
  const maxH = Math.max(1, ...candidates.map((l) => l.h));
  const scored = candidates
    .map((l) => ({ ...l, line: l.text, text: l.text.replace(/^([A-Z][A-Za-z.'-]*(?:\s+[A-Z][A-Za-z.'-]*)+)\s+(?:\d{1,2}|[a-z][A-Za-z]?)$/, "$1") }))
    .filter((l) => l.line !== title && l.line !== company && nameLike(l.text))
    .map((l, idx) => {
      const tokens = l.text.toLowerCase().replace(/^(dr|mr|mrs|ms|er|ca|adv|prof|capt|col)\.?\s+/, "").split(/[\s.'-]+/).filter((t) => t.length >= 3);
      const emailHit = emailUsers.some((u) => tokens.some((t) => u.includes(t) || t.includes(u)));
      const isLogo = !!mainDomain && tokens.length > 0 && tokens.every((t) => mainDomain.includes(t));
      const score = (l.h / maxH) * 40 + (emailHit ? 45 : 0) + l.conf * 0.15 - idx * 1.5 - (isLogo ? 60 : 0);
      return { text: l.text, line: l.line, score };
    })
    .sort((a, b) => b.score - a.score);
  const name = scored[0]?.text ?? "", nameLine = scored[0]?.line ?? "";

  // Company fallback: the domain name ("thinkhealth.in" → "Think Health"), or the line that spells it.
  if (!company && mainDomain) {
    const squash = (l: string) => l.toLowerCase().replace(/[^a-z0-9]/g, "");
    const line = cand.find((l) => l !== nameLine && l !== title && lev(squash(l), mainDomain) <= Math.max(1, Math.floor(mainDomain.length / 5)));
    company = line || prettyDomain(mainDomain);
  }

  // Address: every address-looking line (street, building, PIN code), joined in card order.
  const addrLines = lines.filter((l) =>
    l !== nameLine && l !== title && l !== company && !/@/.test(l) && !sites.some((w) => l.includes(w)) &&
    (ADDRESS_WORDS.test(l) || /\b\d{3}\s?\d{3}\b/.test(l.replace(/\+?\d[\d\s-]{9,}/g, "")) || /^\d{1,4}[,/-]?\s*[A-Za-z]/.test(l)) &&
    !/^\+?\d[\d\s().-]{8,}$/.test(l));
  const address = addrLines.join(", ").replace(/,\s*,/g, ",").replace(/\.\s*,/g, ",").replace(/[,.\s]+$/, "");
  const pin = /\b(\d{3}\s?\d{3})\b/.exec(address);
  const cityFromList = (all.match(CITIES) ?? [""])[0];
  const city = cityFromList
    ? smartCase(cityFromList.charAt(0).toUpperCase() + cityFromList.slice(1))
    : pin ? address.slice(0, pin.index).split(/[,-]/).map((s) => s.trim()).filter(Boolean).pop() ?? "" : "";

  return {
    name: smartCase(name),
    title: smartCase(title),
    company: smartCase(company),
    emails,
    phones,
    website: sites.join(", "),
    address,
    city,
    notes: "",
    lines,
    method: "ocr",
  };
}
