// Team accounts + automatic cloud backup/sync in MongoDB (Atlas free tier).
// Each account's leads, templates, card photos and settings are stored as small records;
// every device logged in to the same account pulls the others' changes.
import { createHash, createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { MongoClient } from "mongodb";

const scrypt = promisify(scryptCb);
const URI = (process.env.MONGODB_URI ?? "").trim();
const DB_NAME = process.env.MONGODB_DB || "sampark";
export const accountsEnabled = () => !!URI;

// Signing key for login tokens: AUTH_SECRET if set, else derived from the (secret) database URI.
const SECRET = process.env.AUTH_SECRET || createHash("sha256").update(`sampark-auth:${URI}`).digest("hex");
const TOKEN_DAYS = 60;
const STORES = new Set(["leads", "templates", "cards", "kv"]);
const MAX_PAGE = 2.5 * 1024 * 1024; // keep replies under Vercel's 4.5 MB limit

/* ───────── database ───────── */

const g = globalThis;
async function db() {
  if (!g.__samparkMongo) {
    g.__samparkMongo = new MongoClient(URI, { maxPoolSize: 5, serverSelectionTimeoutMS: 10000 }).connect().then(async (c) => {
      const d = c.db(DB_NAME);
      await d.collection("records").createIndex({ uid: 1, rev: 1, _id: 1 }).catch(() => undefined);
      return d;
    }).catch((e) => { g.__samparkMongo = null; throw e; });
  }
  return g.__samparkMongo;
}

/* ───────── tokens & passwords ───────── */

const b64u = (b) => Buffer.from(b).toString("base64url");
const sign = (s) => createHmac("sha256", SECRET).update(s).digest("base64url");

export function makeToken(user) {
  const body = b64u(JSON.stringify({ u: user.email, n: user.name, e: Date.now() + TOKEN_DAYS * 864e5 }));
  return `${body}.${sign(body)}`;
}

export function readToken(token) {
  const [body, sig] = String(token ?? "").split(".");
  if (!body || !sig) return null;
  const want = Buffer.from(sign(body)), got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    return p.e > Date.now() ? { email: p.u, name: p.n } : null;
  } catch { return null; }
}

export function userFrom(req, url) {
  const h = String(req.headers.authorization ?? "");
  return readToken(h.startsWith("Bearer ") ? h.slice(7) : url.searchParams.get("token"));
}

async function hashPassword(pass, salt = randomBytes(16).toString("hex")) {
  const hash = (await scrypt(pass, salt, 64)).toString("hex");
  return { salt, hash };
}

// Slows down password guessing: 8 failed logins per email+IP per 15 minutes.
const fails = new Map();
function guard(key) {
  const now = Date.now();
  const list = (fails.get(key) ?? []).filter((t) => now - t < 15 * 60e3);
  fails.set(key, list);
  return list;
}

const cleanEmail = (v) => String(v ?? "").trim().toLowerCase().slice(0, 160);
const okEmail = (v) => /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]{2,}$/.test(v);

/* ───────── routes ───────── */

/**
 * Handles /api/auth/* and /api/sync. Returns false if the path isn't one of these.
 * `h` = { json, readJson, HttpError, accessCode, sameSecret, ip }
 */
export async function accountsApi(req, res, url, h) {
  const path = url.pathname;
  const { json, readJson, HttpError } = h;

  if (path === "/api/auth/config" && req.method === "GET") {
    return json(res, 200, { accounts: accountsEnabled(), codeRequired: !!h.accessCode }), true;
  }
  if (!path.startsWith("/api/auth/") && path !== "/api/sync") return false;
  if (!accountsEnabled()) throw new HttpError(404, "Accounts are not set up on this server");

  if (path === "/api/auth/signup" && req.method === "POST") {
    const b = await readJson(req, 10_000);
    const email = cleanEmail(b.email), name = String(b.name ?? "").trim().slice(0, 60), pass = String(b.password ?? "");
    if (h.accessCode && !h.sameSecret(String(b.code ?? "").trim(), h.accessCode)) throw new HttpError(403, "Wrong team access code — ask your admin for it.");
    if (name.length < 2) throw new HttpError(400, "Enter your name");
    if (!okEmail(email)) throw new HttpError(400, "Enter a valid email address");
    if (pass.length < 6) throw new HttpError(400, "Password must be at least 6 characters");
    const users = (await db()).collection("users");
    const { salt, hash } = await hashPassword(pass);
    try {
      await users.insertOne({ _id: email, name, salt, hash, createdAt: new Date() });
    } catch (e) {
      if (e?.code === 11000) throw new HttpError(409, "An account with this email already exists — log in instead.");
      throw e;
    }
    const user = { email, name };
    return json(res, 200, { token: makeToken(user), user }), true;
  }

  if (path === "/api/auth/login" && req.method === "POST") {
    const b = await readJson(req, 10_000);
    const email = cleanEmail(b.email), pass = String(b.password ?? "");
    const key = `${email}|${h.ip}`;
    if (guard(key).length >= 8) throw new HttpError(429, "Too many wrong attempts — wait 15 minutes and try again.");
    const u = await (await db()).collection("users").findOne({ _id: email });
    const ok = u && timingSafeEqual(Buffer.from((await hashPassword(pass, u.salt)).hash, "hex"), Buffer.from(u.hash, "hex"));
    if (!ok) { guard(key).push(Date.now()); throw new HttpError(401, "Wrong email or password"); }
    fails.delete(key);
    const user = { email, name: u.name };
    return json(res, 200, { token: makeToken(user), user }), true;
  }

  const me = userFrom(req, url);
  if (!me) return json(res, 401, { error: "Please log in again", needLogin: true }), true;

  if (path === "/api/auth/me" && req.method === "GET") return json(res, 200, { user: me }), true;

  if (path === "/api/auth/password" && req.method === "POST") {
    const b = await readJson(req, 10_000);
    const users = (await db()).collection("users");
    const u = await users.findOne({ _id: me.email });
    if (!u || (await hashPassword(String(b.current ?? ""), u.salt)).hash !== u.hash) throw new HttpError(400, "Current password is wrong");
    if (String(b.password ?? "").length < 6) throw new HttpError(400, "New password must be at least 6 characters");
    await users.updateOne({ _id: me.email }, { $set: await hashPassword(String(b.password)) });
    return json(res, 200, { ok: true }), true;
  }

  // Push local changes, pull everyone else's. Newest edit (by the device's clock) wins.
  if (path === "/api/sync" && req.method === "POST") {
    const b = await readJson(req, 4 * 1024 * 1024);
    const records = (await db()).collection("records");
    const uid = me.email;
    const now = Date.now();
    const changes = Array.isArray(b.changes) ? b.changes.slice(0, 500) : [];
    const ops = [];
    for (const c of changes) {
      const store = String(c?.store ?? ""), key = String(c?.key ?? "").slice(0, 200);
      const ts = Number(c?.ts) || now;
      if (!STORES.has(store) || !key) continue;
      const doc = { uid, store, key, ts, rev: now, deleted: !!c.deleted, data: c.deleted ? null : c.data ?? null };
      ops.push({ updateOne: { filter: { _id: `${uid}|${store}|${key}`, ts: { $lte: ts } }, update: { $set: doc }, upsert: true } });
    }
    if (ops.length) {
      try { await records.bulkWrite(ops, { ordered: false }); }
      catch (e) {
        // A duplicate-key error means the server already had a newer copy of that record — keep it.
        const errs = e?.writeErrors ?? [];
        if (!errs.length || errs.some((w) => (w.code ?? w.err?.code) !== 11000)) throw e;
      }
    }

    // Pull: everything changed since the device's last sync (10 s overlap for clock drift), paged.
    const cur = b.cursor && typeof b.cursor.rev === "number" ? b.cursor : { rev: Math.max(0, (Number(b.since) || 0) - 10_000), id: "" };
    const q = { uid, $or: [{ rev: { $gt: cur.rev } }, { rev: cur.rev, _id: { $gt: cur.id } }] };
    const out = [];
    let size = 0, last = null, more = false;
    for await (const d of records.find(q).sort({ rev: 1, _id: 1 }).limit(2000)) {
      const s = JSON.stringify(d.data ?? null).length + 200;
      if (out.length && size + s > MAX_PAGE) { more = true; break; }
      size += s;
      out.push({ store: d.store, key: d.key, deleted: d.deleted, data: d.data });
      last = { rev: d.rev, id: d._id };
    }
    if (out.length === 2000) more = true;
    return json(res, 200, { changes: out, now, cursor: more ? last : null }), true;
  }

  throw new HttpError(404, "Not found");
}
