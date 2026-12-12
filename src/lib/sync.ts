"use client";
/**
 * Account mode: data lives in this browser (fast, works offline) AND is backed up to the
 * team's MongoDB automatically. Every change is queued, pushed within a second or two, and
 * changes made on the account's other devices are pulled every 20 seconds and on focus.
 */
import { authHeader, sessionExpired } from "./auth";
import { idb, LocalBackend, type BackendStatus, type DataSnapshot, type StoreName } from "./storage";

const apiUrl = (path: string) => new URL(`api/${path}`, document.baseURI).href;
const hash = (s: string) => { let h = 5381; for (const c of s) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0; return h.toString(36); };
const STORES: StoreName[] = ["leads", "templates", "cards", "kv"];
const MAX_BATCH = 2_000_000; // bytes per push (Vercel accepts up to 4.5 MB)

interface Change { store: StoreName; key: string; ts: number; deleted?: boolean; data?: unknown }
interface SyncReply { changes: { store: StoreName; key: string; deleted: boolean; data: unknown }[]; now: number; cursor: { rev: number; id: string } | null }

class AccountBackend extends LocalBackend {
  private outboxKey: string;
  private sinceKey: string;
  private status?: (s: BackendStatus) => void;
  private running: Promise<void> | null = null;
  private again = false;
  private timer?: ReturnType<typeof setTimeout>;
  private stopFns: (() => void)[] = [];

  constructor(db: IDBDatabase | null, id: string) {
    super(db);
    this.kind = "account";
    this.outboxKey = `sampark-outbox-${id}`;
    this.sinceKey = `sampark-since-${id}`;
    this.onWrite = (store, key) => { this.queue(store, key); this.soon(); };
  }

  /* ── outbox: "store|key" → time of the latest local change ── */
  private outbox(): Record<string, number> {
    try { return JSON.parse(localStorage.getItem(this.outboxKey) || "{}"); } catch { return {}; }
  }
  private saveOutbox(o: Record<string, number>) {
    try { localStorage.setItem(this.outboxKey, JSON.stringify(o)); } catch { /* full: retried next time */ }
    this.status?.({ pending: Object.keys(o).length });
  }
  queue(store: StoreName, key: string) {
    const o = this.outbox();
    o[`${store}|${key}`] = Date.now();
    this.saveOutbox(o);
  }

  subscribe(onData: (d: DataSnapshot) => void, onStatus: (s: BackendStatus) => void) {
    this.status = onStatus;
    const stop = super.subscribe(onData, onStatus);
    const kick = () => { if (document.visibilityState === "visible") this.sync(); };
    window.addEventListener("focus", kick);
    window.addEventListener("online", kick);
    document.addEventListener("visibilitychange", kick);
    const iv = setInterval(kick, 20_000);
    this.stopFns = [() => window.removeEventListener("focus", kick), () => window.removeEventListener("online", kick), () => document.removeEventListener("visibilitychange", kick), () => clearInterval(iv)];
    this.status({ pending: Object.keys(this.outbox()).length });
    this.sync();
    return () => { stop(); this.stopFns.forEach((f) => f()); clearTimeout(this.timer); };
  }

  private soon() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.sync(), 1200);
  }

  /** Push queued changes, pull other devices' changes. Safe to call any time. */
  sync(): Promise<void> {
    if (this.running) { this.again = true; return this.running; }
    this.running = this.run().finally(() => {
      this.running = null;
      if (this.again) { this.again = false; this.sync(); }
    });
    return this.running;
  }

  private async post(body: unknown): Promise<SyncReply> {
    const res = await fetch(apiUrl("sync"), { method: "POST", headers: { "content-type": "application/json", ...authHeader() }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) { sessionExpired(); throw new Error("Logged out"); }
    if (!res.ok) throw new Error((data as { error?: string }).error || `Backup failed (${res.status})`);
    return data as SyncReply;
  }

  private async run() {
    this.status?.({ syncing: true });
    try {
      const since = Number(localStorage.getItem(this.sinceKey) || 0);
      let cursor: SyncReply["cursor"] = null;
      let firstNow = 0;
      let pulled = 0;
      for (let round = 0; round < 200; round++) {
        // Next batch of local changes.
        const box = this.outbox();
        const changes: Change[] = [];
        let size = 0;
        for (const [k, ts] of Object.entries(box)) {
          const i = k.indexOf("|");
          const store = k.slice(0, i) as StoreName, key = k.slice(i + 1);
          const data = await this.rawGet(store, key);
          const c: Change = data === undefined ? { store, key, ts, deleted: true } : { store, key, ts, data };
          const s = JSON.stringify(c).length;
          if (changes.length && size + s > MAX_BATCH) break;
          changes.push(c); size += s;
        }
        if (!changes.length && round > 0 && !cursor) break;

        const reply = await this.post(cursor ? { changes, cursor } : { changes, since });
        if (!firstNow) firstNow = reply.now;

        // Sent: drop from the outbox unless edited again meanwhile.
        const after = this.outbox();
        for (const c of changes) if (after[`${c.store}|${c.key}`] === c.ts) delete after[`${c.store}|${c.key}`];
        this.saveOutbox(after);

        // Apply other devices' changes (a record still waiting to upload keeps the local copy).
        for (const c of reply.changes) {
          if (!STORES.includes(c.store) || after[`${c.store}|${c.key}`]) continue;
          if (c.deleted) await this.rawDel(c.store, c.key);
          else await this.rawPut(c.store, c.key, c.data);
          pulled++;
        }
        cursor = reply.cursor;
        if (!cursor && !Object.keys(this.outbox()).length) break;
      }
      if (firstNow) localStorage.setItem(this.sinceKey, String(firstNow));
      if (pulled) await this.refresh();
      this.status?.({ syncing: false, lastSyncAt: Date.now(), syncError: undefined });
    } catch (e) {
      const offline = typeof navigator !== "undefined" && !navigator.onLine;
      this.status?.({ syncing: false, syncError: offline ? "Offline — changes are saved here and back up when you reconnect." : (e as Error).message });
    }
  }

  /** First login on a device that already has leads from before accounts: upload them to this account. */
  async adoptLegacy() {
    const flag = "sampark-legacy-adopted";
    if (localStorage.getItem(flag)) return;
    localStorage.setItem(flag, "1");
    try {
      const old = new LocalBackend(await idb("sampark"));
      for (const store of STORES) {
        for (const [key, value] of await old.rawEntries(store)) {
          if ((await this.rawGet(store, key)) !== undefined) continue;
          await this.rawPut(store, key, value);
          this.queue(store, key);
        }
      }
    } catch { /* nothing to adopt */ }
  }
}

export async function connectAccount(email: string) {
  const id = hash(email.toLowerCase());
  let db: IDBDatabase | null = null;
  try { db = await idb(`sampark-u-${id}`); } catch { /* storage blocked: memory only */ }
  const b = new AccountBackend(db, id);
  await b.adoptLegacy();
  return b;
}
