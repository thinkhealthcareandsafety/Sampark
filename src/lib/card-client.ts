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
  await img.decode();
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

/** Rotates a photo by 90 / 180 / 270 degrees (for cards photographed sideways or upside down). */
async function rotate(dataUrl: string, deg: 0 | 90 | 180 | 270): Promise<string> {
  if (!deg) return dataUrl;
  const img = await loadBitmap(dataUrl);
  const canvas = document.createElement("canvas");
  const swap = deg === 90 || deg === 270;
  canvas.width = swap ? img.height : img.width;
  canvas.height = swap ? img.width : img.height;
  const ctx = canvas.getContext("2d")!;
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((deg * Math.PI) / 180);
  ctx.drawImage(img, -img.width / 2, -img.height / 2);
  return canvas.toDataURL("image/jpeg", 0.92);
}

/** Grayscale + contrast stretch + upscale — markedly improves free OCR accuracy on photos. */
async function preprocessForOcr(dataUrl: string): Promise<string> {
  const img = await loadBitmap(dataUrl);
  const target = Math.max(img.width, img.height) < 1600 ? 2000 : Math.max(img.width, img.height);
  const scale = Math.min(2.5, target / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const px = data.data;
  const hist = new Uint32Array(256);
  for (let i = 0; i < px.length; i += 4) {
    const g = (px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114) | 0;
    px[i] = px[i + 1] = px[i + 2] = g;
    hist[g]++;
  }
  // Stretch between the 2nd and 98th percentile.
  const total = px.length / 4;
  let lo = 0, hi = 255, acc = 0;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > total * 0.02) { lo = v; break; } }
  acc = 0;
  for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > total * 0.02) { hi = v; break; } }
  const range = Math.max(1, hi - lo);
  // Dark cards with light text: invert so text is dark on light.
  let mean = 0;
  for (let v = 0; v < 256; v++) mean += v * hist[v];
  const invert = mean / total < 110;
  for (let i = 0; i < px.length; i += 4) {
    let g = Math.min(255, Math.max(0, ((px[i] - lo) * 255) / range));
    if (invert) g = 255 - g;
    px[i] = px[i + 1] = px[i + 2] = g;
  }
  ctx.putImageData(data, 0, 0);
  return canvas.toDataURL("image/png");
}

/* ═══════════════════════ QR codes (vCard / MECARD on cards) ═══════════════════════ */

async function readQr(dataUrl: string): Promise<string | null> {
  const { default: jsQR } = await import("jsqr");
  const img = await loadBitmap(dataUrl);
  const scan = (canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D) => {
    const d = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(d.data, d.width, d.height, { inversionAttempts: "attemptBoth" })?.data || null;
  };
  // Whole photo at a few sizes…
  for (const side of [1800, 1200, 800]) {
    const { canvas, ctx } = draw(img, side);
    const hit = scan(canvas, ctx);
    if (hit) return hit;
  }
  // …then overlapping zoomed-in crops, for small QR codes in the corner of a card.
  const W = img.width, H = img.height;
  for (const [fx, fy] of [[0, 0], [0.4, 0], [0, 0.4], [0.4, 0.4], [0.2, 0.2]]) {
    const cw = W * 0.6, ch = H * 0.6;
    const canvas = document.createElement("canvas");
    const scale = Math.min(2, 1200 / Math.max(cw, ch));
    canvas.width = Math.round(cw * scale);
    canvas.height = Math.round(ch * scale);
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(img, W * fx, H * fy, cw, ch, 0, 0, canvas.width, canvas.height);
    const hit = scan(canvas, ctx);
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

type OcrWorker = { recognize(img: string, options?: object, output?: object): Promise<{ data: { text: string; confidence: number; blocks?: unknown } }>; terminate(): Promise<unknown> };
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
export interface OcrLine { text: string; h: number; conf: number }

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
  const qr = await readQr(dataUrl).catch(() => null);
  const fromQr = qr ? contactFromQr(qr) : null;
  if (fromQr && (fromQr.name || fromQr.phones.length || fromQr.emails.length)) return fromQr;

  const job = queue.then(async () => {
    const worker = await ocrWorker();
    // Try the photo as taken; if little is found, the card was probably photographed sideways —
    // try the other orientations and keep whichever reads best.
    const angles = [0, 90, 270, 180] as const;
    let best: { parsed: ScannedContact; score: number } | null = null;
    for (const [i, deg] of angles.entries()) {
      // First pass fills 0–100%; extra angles (rarely needed) creep from 70% to 99%.
      progressCb = onProgress && (i === 0 ? onProgress : (p: number) => onProgress(0.7 + 0.29 * ((i - 1 + p) / 3)));
      const prepared = await preprocessForOcr(await rotate(dataUrl, deg));
      const { data } = await worker.recognize(prepared, {}, { text: true, blocks: true });
      const meta = linesFromBlocks((data as { blocks?: OcrBlocks | null }).blocks);
      const parsed = parseCardText(meta.length ? meta.map((l) => l.text).join("\n") : data.text, meta.length ? meta : undefined);
      const score = readScore(parsed, data.confidence);
      if (!best || score > best.score) best = { parsed, score };
      if (isGoodRead(parsed, data.confidence)) break;
    }
    const parsed = best!.parsed;
    if (qr && !fromQr) {
      if (/^https?:\/\//i.test(qr) && !parsed.website) parsed.website = qr;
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
      .map((p) => p.trim())
      .filter((p) => { const n = p.replace(/\D/g, "").length; return n >= 10 && n <= 13; }),
  )].sort((a, b) => Number(/^(\+91[\s-]?)?[6-9]\d{4}/.test(b.replace(/[^\d+]/g, ""))) - Number(/^(\+91[\s-]?)?[6-9]\d{4}/.test(a.replace(/[^\d+]/g, ""))));

  // Websites: anything domain-like that is not part of an email address.
  const sites = [...new Set(
    lines.flatMap((l) => [...l.matchAll(/(?<![@\w.])(?:https?:\/\/)?(?:www\.)?[A-Za-z0-9-]{2,}\.(?:com|in|co\.in|org|net|io|co|org\.in|biz|info|health|care)\b(?:\/\S*)?(?![@\w])/gi)].map((m) => m[0]))
      .filter((w) => !lines.some((l) => l.includes("@" + w))),
  )];
  const website = sites[0] ?? "";
  const siteDomain = (w: string) => w.replace(/^(https?:\/\/)?(www\.)?/i, "").split("/")[0].toLowerCase();
  // OCR slips one letter in an email domain ("thinkheatth.in") — fix it when the printed website is a near match.
  if (sites.length) {
    emails = emails.map((e) => {
      const [user, dom] = e.split("@");
      const close = sites.map(siteDomain).find((sd) => sd !== dom && Math.abs(sd.length - dom.length) <= 2 && lev(sd, dom) <= 2);
      return close ? `${user}@${close}` : e;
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

  const mainDomain = siteDomain(website || emails.find((e) => !/gmail|yahoo|outlook|hotmail|rediff|icloud|ymail|live\./i.test(e))?.split("@")[1] || "").split(".")[0];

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
    .filter((l) => nameLike(l.text))
    .map((l, idx) => {
      const tokens = l.text.toLowerCase().replace(/^(dr|mr|mrs|ms|er|ca|adv|prof|capt|col)\.?\s+/, "").split(/[\s.'-]+/).filter((t) => t.length >= 3);
      const emailHit = emailUsers.some((u) => tokens.some((t) => u.includes(t) || t.includes(u)));
      const isLogo = !!mainDomain && tokens.length > 0 && tokens.every((t) => mainDomain.includes(t));
      const score = (l.h / maxH) * 40 + (emailHit ? 45 : 0) + l.conf * 0.15 - idx * 1.5 - (isLogo ? 60 : 0);
      return { text: l.text, score };
    })
    .sort((a, b) => b.score - a.score);
  const name = scored[0]?.text ?? "";

  // Company fallback: the domain name ("thinkhealth.in" → "Think Health"), or the line that spells it.
  if (!company && mainDomain) {
    const squash = (l: string) => l.toLowerCase().replace(/[^a-z0-9]/g, "");
    const line = cand.find((l) => l !== name && l !== title && lev(squash(l), mainDomain) <= Math.max(1, Math.floor(mainDomain.length / 5)));
    company = line || prettyDomain(mainDomain);
  }

  // Address: every address-looking line (street, building, PIN code), joined in card order.
  const addrLines = lines.filter((l) =>
    l !== name && l !== title && l !== company && !/@/.test(l) && !sites.some((w) => l.includes(w)) &&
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
