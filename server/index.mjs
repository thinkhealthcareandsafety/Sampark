// Sampark local server — serves the built app (out/) and sends follow-up emails through
// your existing Zoho Mail account over SMTP. No paid services: Zoho SMTP is part of your
// Zoho Mail plan. Credentials stay in .env.local on this computer and never reach the browser.
//
//   npm run build   (once, or after code changes)
//   npm start       → http://localhost:3000
import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { mkdir, readdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";
import { networkInterfaces } from "node:os";
import nodemailer from "nodemailer";

const ROOT = resolve(import.meta.dirname, "..");
for (const f of [".env.local", ".env"]) {
  try { process.loadEnvFile(join(ROOT, f)); } catch { /* file is optional */ }
}

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || "0.0.0.0";
const SITE = join(ROOT, "out");
const ATTACH_DIR = join(ROOT, "data", "attachments");

const SMTP = {
  host: process.env.ZOHO_SMTP_HOST || "smtp.zoho.in",
  port: Number(process.env.ZOHO_SMTP_PORT) || 465,
  user: process.env.ZOHO_SMTP_USER || "sales3@thinkhealth.in",
  pass: process.env.ZOHO_SMTP_PASS || "",
  fromName: process.env.ZOHO_FROM_NAME || "Think Health Care and Safety",
};
const configured = () => !!SMTP.pass;

const MB = 1024 * 1024;
const MAX_FILE = 15 * MB; // one attachment
const MAX_MAIL = 20 * MB; // all attachments of one email (Zoho's SMTP limit is about 20 MB)
const ALLOWED_EXT = new Set([".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".jpg", ".jpeg", ".png", ".webp", ".txt", ".csv", ".zip"]);

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8",
  ".csv": "text/csv; charset=utf-8", ".wasm": "application/wasm", ".woff2": "font/woff2", ".pdf": "application/pdf",
  ".map": "application/json",
};

/* ───────────── helpers ───────────── */

const json = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
};

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function readJson(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new HttpError(413, `Too large — keep files under ${Math.round(limit / MB)} MB`);
    chunks.push(c);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"); } catch { throw new HttpError(400, "Invalid request"); }
}

/** Keeps a file name safe to store: no folders, no odd characters, allowed type only. */
function safeName(name) {
  const base = String(name ?? "").split(/[\\/]/).pop().replace(/[^\w .()&+,-]/g, "").replace(/\s+/g, " ").trim().slice(0, 120);
  if (!base || base.startsWith(".")) throw new HttpError(400, "Invalid file name");
  if (!ALLOWED_EXT.has(extname(base).toLowerCase())) throw new HttpError(400, `File type not allowed (${[...ALLOWED_EXT].join(" ")})`);
  return base;
}

const isEmail = (v) => typeof v === "string" && v.length <= 160 && /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]{2,}$/.test(v.trim());

const LINKS_FILE = () => join(ATTACH_DIR, "links.json");
async function readLinks() {
  try { return JSON.parse(await readFile(LINKS_FILE(), "utf8")); } catch { return {}; }
}

async function listAttachments() {
  await mkdir(ATTACH_DIR, { recursive: true });
  const links = await readLinks();
  const names = (await readdir(ATTACH_DIR)).filter((n) => ALLOWED_EXT.has(extname(n).toLowerCase())).sort((a, b) => a.localeCompare(b));
  return Promise.all(names.map(async (name) => ({ name, size: (await stat(join(ATTACH_DIR, name))).size, ...(links[name] ? { link: links[name] } : {}) })));
}

/** Plain-text email → simple HTML with clickable links (keeps the rep's line breaks and indents). */
function toHtml(text) {
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const body = esc(text)
    .replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)\]]/g, (url) => `<a href="${url.replace(/"/g, "%22")}">${url}</a>`)
    .split("\n")
    .map((line) => line.replace(/^ +/, (sp) => "&nbsp;".repeat(sp.length)))
    .join("<br>\n");
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#1f2937">${body}</div>`;
}

const isLocal = (req) => ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress ?? "");

/** Tries the login against Zoho; returns the host that accepted it. */
async function verifyLogin(user, pass, hosts) {
  let lastErr;
  for (const host of hosts) {
    const t = nodemailer.createTransport({ host, port: SMTP.port, secure: SMTP.port === 465, auth: { user, pass }, connectionTimeout: 15000 });
    try { await t.verify(); t.close(); return host; } catch (e) { lastErr = e; t.close(); }
  }
  throw lastErr;
}

/** Writes/updates keys in .env.local, keeping every other line as it was. */
async function saveEnv(values) {
  const file = join(ROOT, ".env.local");
  const lines = (await readFile(file, "utf8").catch(() => "")).split(/\r?\n/);
  for (const [k, v] of Object.entries(values)) {
    const i = lines.findIndex((l) => l.startsWith(`${k}=`));
    if (i >= 0) lines[i] = `${k}=${v}`; else lines.push(`${k}=${v}`);
  }
  await writeFile(file, lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n");
}

let transporter = null;
function mailer() {
  transporter ??= nodemailer.createTransport({
    host: SMTP.host, port: SMTP.port, secure: SMTP.port === 465,
    auth: { user: SMTP.user, pass: SMTP.pass },
    pool: true, maxConnections: 1, maxMessages: 50,
  });
  return transporter;
}

function friendlySmtpError(e) {
  const msg = String(e?.message ?? e);
  if (e?.code === "EAUTH" || /535|auth/i.test(msg)) return `Zoho rejected the login for ${SMTP.user}. Use an App Password (not your normal password), and make sure IMAP access is on in Zoho Mail › Settings › Mail Accounts.`;
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ESOCKET|ECONNECTION/i.test(e?.code ?? msg)) return `Could not reach ${SMTP.host}. Check the internet connection (or set ZOHO_SMTP_HOST=smtp.zoho.com if your account is not on the India data centre).`;
  if (/550|554|limit|quota/i.test(msg)) return `Zoho refused the message: ${msg}`;
  return msg;
}

// Simple send limits so a mistake can't flood Zoho (and get the account blocked).
const sent = [];
function checkRate() {
  const now = Date.now();
  while (sent.length && now - sent[0] > 60 * 60 * 1000) sent.shift();
  const lastMinute = sent.filter((t) => now - t < 60 * 1000).length;
  if (lastMinute >= 20) throw new HttpError(429, "Sending too fast — wait a minute and try again.");
  if (sent.length >= 200) throw new HttpError(429, "Hourly limit of 200 emails reached — try again later.");
  sent.push(now);
}

/* ───────────── API ───────────── */

async function api(req, res, url) {
  // Only pages served by this server may call the API (blocks other websites from using it).
  const origin = req.headers.origin;
  if (req.method !== "GET" && origin) {
    let host = "";
    try { host = new URL(origin).host; } catch { /* "null" or malformed */ }
    if (host !== req.headers.host) throw new HttpError(403, "Forbidden");
  }

  const path = url.pathname;

  if (path === "/api/mail/status" && req.method === "GET") {
    let check;
    if (url.searchParams.has("check") && configured()) {
      try { await mailer().verify(); check = { ok: true }; } catch (e) { check = { ok: false, error: friendlySmtpError(e) }; }
    }
    return json(res, 200, { configured: configured(), from: SMTP.user, fromName: SMTP.fromName, host: SMTP.host, attachments: await listAttachments(), check, canSetup: isLocal(req) });
  }

  // Connect Zoho Mail from the app — only from the computer running the server.
  if (path === "/api/mail/setup" && req.method === "POST") {
    if (!isLocal(req)) throw new HttpError(403, "For safety, connect Zoho Mail from the office computer that runs Sampark (open http://localhost:3000 there).");
    const body = await readJson(req, 10_000);
    const user = String(body.user ?? SMTP.user).trim().toLowerCase();
    const pass = String(body.pass ?? "").replace(/\s+/g, "");
    if (!isEmail(user)) throw new HttpError(400, "Enter a valid Zoho email address");
    if (pass.length < 8) throw new HttpError(400, "Paste the app password generated in Zoho (12 characters)");
    const hosts = [...new Set([SMTP.host, "smtp.zoho.in", "smtp.zoho.com"])];
    let host;
    try { host = await verifyLogin(user, pass, hosts); } catch (e) { throw new HttpError(400, friendlySmtpError(e)); }
    await saveEnv({ ZOHO_SMTP_USER: user, ZOHO_SMTP_PASS: pass, ZOHO_SMTP_HOST: host });
    Object.assign(SMTP, { user, pass, host });
    transporter?.close(); transporter = null;
    console.log(`[mail] connected as ${user} via ${host}`);
    return json(res, 200, { ok: true, from: user, host });
  }

  if (path === "/api/mail/setup" && req.method === "DELETE") {
    if (!isLocal(req)) throw new HttpError(403, "Disconnect from the office computer that runs Sampark.");
    await saveEnv({ ZOHO_SMTP_PASS: "" });
    SMTP.pass = "";
    transporter?.close(); transporter = null;
    return json(res, 200, { ok: true });
  }

  if (path === "/api/attachments" && req.method === "GET") return json(res, 200, { attachments: await listAttachments() });

  if (path === "/api/attachments/file" && req.method === "GET") {
    const name = safeName(url.searchParams.get("name"));
    const file = join(ATTACH_DIR, name);
    await stat(file).catch(() => { throw new HttpError(404, "Not found"); });
    res.writeHead(200, { "content-type": MIME[extname(name).toLowerCase()] ?? "application/octet-stream", "content-disposition": `inline; filename="${name}"` });
    return createReadStream(file).pipe(res);
  }

  if (path === "/api/attachments" && req.method === "POST") {
    const body = await readJson(req, MAX_FILE * 1.4);
    const name = safeName(body.name);
    const data = Buffer.from(String(body.data ?? ""), "base64");
    if (!data.length) throw new HttpError(400, "Empty file");
    if (data.length > MAX_FILE) throw new HttpError(413, "File is larger than 15 MB");
    await mkdir(ATTACH_DIR, { recursive: true });
    await writeFile(join(ATTACH_DIR, name), data);
    return json(res, 200, { attachments: await listAttachments() });
  }

  // Public share link for a brochure (Google Drive / Zoho WorkDrive) — added to WhatsApp messages.
  if (path === "/api/attachments/link" && req.method === "PUT") {
    const body = await readJson(req, 10_000);
    const name = safeName(body.name);
    const link = String(body.link ?? "").trim();
    if (link && !/^https:\/\/\S{8,500}$/i.test(link)) throw new HttpError(400, "Paste a full https:// share link");
    const links = await readLinks();
    if (link) links[name] = link; else delete links[name];
    await mkdir(ATTACH_DIR, { recursive: true });
    await writeFile(LINKS_FILE(), JSON.stringify(links, null, 2));
    return json(res, 200, { attachments: await listAttachments() });
  }

  if (path === "/api/attachments" && req.method === "DELETE") {
    const name = safeName(url.searchParams.get("name"));
    await unlink(join(ATTACH_DIR, name)).catch(() => undefined);
    const links = await readLinks();
    if (links[name]) { delete links[name]; await writeFile(LINKS_FILE(), JSON.stringify(links, null, 2)); }
    return json(res, 200, { attachments: await listAttachments() });
  }

  if (path === "/api/mail/send" && req.method === "POST") {
    if (!configured()) throw new HttpError(503, "Zoho Mail is not set up yet — add ZOHO_SMTP_PASS to .env.local and restart the server.");
    const body = await readJson(req, MAX_MAIL * 1.4 + MB);
    const to = String(body.to ?? "").trim();
    if (!isEmail(to)) throw new HttpError(400, "Invalid recipient email");
    const subject = String(body.subject ?? "").replace(/[\r\n]+/g, " ").trim().slice(0, 300);
    const text = String(body.text ?? "").slice(0, 50_000);
    if (!subject || !text.trim()) throw new HttpError(400, "Subject and message are required");

    // Default attachments: the names the rep kept ticked (all of them when not specified).
    const available = await listAttachments();
    const wanted = Array.isArray(body.attachments) ? new Set(body.attachments.map(String)) : null;
    const files = available.filter((a) => !wanted || wanted.has(a.name));
    const attachments = files.map((a) => ({ filename: a.name, path: join(ATTACH_DIR, a.name) }));
    // Extra files added just for this email.
    for (const x of Array.isArray(body.extra) ? body.extra.slice(0, 10) : []) {
      const content = Buffer.from(String(x?.data ?? ""), "base64");
      if (content.length) attachments.push({ filename: safeName(x.name), content });
    }
    const total = files.reduce((n, a) => n + a.size, 0) + attachments.reduce((n, a) => n + (a.content?.length ?? 0), 0);
    if (total > MAX_MAIL) throw new HttpError(413, `Attachments add up to ${(total / MB).toFixed(1)} MB — Zoho allows about 20 MB per email. Untick some files.`);

    checkRate();
    try {
      const info = await mailer().sendMail({
        from: { name: SMTP.fromName, address: SMTP.user },
        to,
        subject,
        text,
        html: toHtml(text),
        attachments,
      });
      console.log(`[mail] sent to ${to.replace(/(.).*@/, "$1***@")} · ${attachments.length} attachment(s)`);
      return json(res, 200, { ok: true, messageId: info.messageId, attachments: attachments.length });
    } catch (e) {
      sent.pop();
      console.error("[mail] failed:", e?.message ?? e);
      throw new HttpError(502, friendlySmtpError(e));
    }
  }

  throw new HttpError(404, "Not found");
}

/* ───────────── static site ───────────── */

async function serveStatic(req, res, url) {
  let rel;
  try { rel = decodeURIComponent(url.pathname); } catch { rel = "/"; }
  let file = normalize(join(SITE, rel));
  if (file !== SITE && !file.startsWith(SITE + sep)) { res.writeHead(403); return res.end(); }
  let info = await stat(file).catch(() => null);
  if (info?.isDirectory()) { file = join(file, "index.html"); info = await stat(file).catch(() => null); }
  if (!info) {
    if (extname(rel)) { res.writeHead(404, { "content-type": "text/plain" }); return res.end("Not found"); }
    file = join(SITE, "index.html"); // hash-routed single page
    info = await stat(file).catch(() => null);
    if (!info) { res.writeHead(500, { "content-type": "text/plain" }); return res.end("App not built yet — run: npm run build"); }
  }
  const ext = extname(file).toLowerCase();
  res.writeHead(200, {
    "content-type": MIME[ext] ?? "application/octet-stream",
    "content-length": info.size,
    "cache-control": rel.includes("/_next/static/") ? "public, max-age=31536000, immutable" : "no-cache",
    "x-content-type-options": "nosniff",
  });
  if (req.method === "HEAD") return res.end();
  createReadStream(file).pipe(res);
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  try {
    if (url.pathname.startsWith("/api/")) await api(req, res, url);
    else await serveStatic(req, res, url);
  } catch (e) {
    if (res.headersSent) return res.end();
    json(res, e instanceof HttpError ? e.status : 500, { error: e instanceof HttpError ? e.message : "Server error" });
    if (!(e instanceof HttpError)) console.error(e);
  }
}).listen(PORT, HOST, () => {
  const lan = Object.values(networkInterfaces()).flat().find((i) => i && i.family === "IPv4" && !i.internal)?.address;
  console.log(`\n  Sampark is running`);
  console.log(`  ➜ This computer: http://localhost:${PORT}`);
  if (lan && HOST === "0.0.0.0") console.log(`  ➜ Phones on the same Wi-Fi: http://${lan}:${PORT}`);
  console.log(`  ➜ Zoho Mail: ${configured() ? `ready — sending as ${SMTP.user} via ${SMTP.host}` : "NOT set up — add ZOHO_SMTP_PASS to .env.local"}\n`);
});
