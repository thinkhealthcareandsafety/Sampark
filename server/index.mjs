// Sampark local server — serves the built app (out/) and sends follow-up emails through
// your existing Zoho Mail account over SMTP. No paid services: Zoho SMTP is part of your
// Zoho Mail plan. Credentials stay in .env.local on this computer and never reach the browser.
//
//   npm run build   (once, or after code changes)
//   npm start       → http://localhost:3000
import "./env.mjs";
import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { networkInterfaces } from "node:os";
import { configured, handleApi, json, MIME, ROOT, SMTP } from "./core.mjs";

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || "0.0.0.0";
const SITE = join(ROOT, "out");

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
  if (url.pathname.startsWith("/api/")) return handleApi(req, res, url);
  try {
    await serveStatic(req, res, url);
  } catch (e) {
    if (res.headersSent) return res.end();
    json(res, 500, { error: "Server error" });
    console.error(e);
  }
}).listen(PORT, HOST, () => {
  const lan = Object.values(networkInterfaces()).flat().find((i) => i && i.family === "IPv4" && !i.internal)?.address;
  console.log(`\n  Sampark is running`);
  console.log(`  ➜ This computer: http://localhost:${PORT}`);
  if (lan && HOST === "0.0.0.0") console.log(`  ➜ Phones on the same Wi-Fi: http://${lan}:${PORT}`);
  console.log(`  ➜ Zoho Mail: ${configured() ? `ready — sending as ${SMTP.user} via ${SMTP.host}` : "NOT set up — add ZOHO_SMTP_PASS to .env.local"}\n`);
});
