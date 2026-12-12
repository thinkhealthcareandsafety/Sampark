"use client";
import type { Lead, Profile, Settings, Template } from "./types";

/**
 * Storage backends — both free:
 *  • CloudBackend: the shared, realtime database of a claude.ai artifact page.
 *    Every teammate who opens the shared link sees the same leads, live.
 *  • LocalBackend: IndexedDB in the browser — works offline on any free static host.
 * The rest of the app only talks to the `Backend` interface.
 */

export interface DataSnapshot {
  leads?: Lead[];
  /** null → nothing saved yet, use defaults */
  templates?: Template[] | null;
  settings?: Settings | null;
  /** Account mode: the rep's own sender details, synced across their devices. */
  profile?: Partial<Profile> | null;
}

export interface BackendStatus {
  stale?: boolean;
  error?: string;
  readOnly?: boolean;
  /** Account mode: cloud backup state. */
  syncing?: boolean;
  lastSyncAt?: number;
  syncError?: string;
  pending?: number;
}

export interface Backend {
  kind: "cloud" | "local" | "account";
  subscribe(onData: (d: DataSnapshot) => void, onStatus: (s: BackendStatus) => void): () => void;
  putLead(lead: Lead): Promise<void>;
  deleteLead(id: string): Promise<void>;
  putTemplate(t: Template): Promise<void>;
  deleteTemplate(id: string): Promise<void>;
  putSettings(s: Settings): Promise<void>;
  putCard(id: string, dataUrl: string): Promise<void>;
  getCard(id: string): Promise<string | null>;
  deleteCard(id: string): Promise<void>;
  putProfile?(p: Profile): Promise<void>;
}

const plain = <T,>(v: T): Record<string, unknown> => JSON.parse(JSON.stringify(v));

/* ═══════════════════════ Cloud (claude.ai artifact db) ═══════════════════════ */

/* Minimal structural types for the artifact runtime's db namespace. */
interface DbSnap { id: string; exists: boolean; data(): Record<string, unknown> | undefined; metadata: { fromCache: boolean } }
interface DbQuerySnap { docs: DbSnap[]; metadata: { fromCache: boolean } }
interface DbError { code: string; message: string }
interface DbDocRef {
  get(): Promise<DbSnap>;
  set(d: Record<string, unknown>): Promise<void>;
  delete(): Promise<void>;
  onSnapshot(next: (s: DbSnap) => void, err?: (e: DbError) => void): () => void;
}
interface DbCollRef { doc(id: string): DbDocRef; onSnapshot(next: (s: DbQuerySnap) => void, err?: (e: DbError) => void): () => void }
interface DbNamespace { doc(path: string): DbDocRef; collection(path: string): DbCollRef }

class CloudBackend implements Backend {
  kind = "cloud" as const;
  private queues = new Map<string, Promise<unknown>>();
  constructor(private db: DbNamespace) {}

  /** One write at a time per document (runtime contract), retried once on a transient error. */
  private write(path: string, fn: () => Promise<void>) {
    const run = async () => {
      try {
        await fn();
      } catch (e) {
        const code = (e as DbError)?.code;
        if (code === "unavailable") {
          await new Promise((r) => setTimeout(r, 400 + Math.random() * 600));
          await fn();
        } else {
          throw Object.assign(new Error(friendlyDbError(e as DbError)), { code });
        }
      }
    };
    const next = (this.queues.get(path) ?? Promise.resolve()).catch(() => undefined).then(run);
    this.queues.set(path, next);
    return next;
  }

  subscribe(onData: (d: DataSnapshot) => void, onStatus: (s: BackendStatus) => void) {
    let confirmed = false;
    const timer = setTimeout(() => !confirmed && onStatus({ stale: true }), 10000);
    const onErr = (e: DbError) => {
      clearTimeout(timer);
      onStatus({ error: friendlyDbError(e) });
    };
    const confirm = (fromCache: boolean) => {
      if (!fromCache && !confirmed) {
        confirmed = true;
        clearTimeout(timer);
        onStatus({ stale: false });
      }
    };

    const unsubs = [
      this.db.collection("leads").onSnapshot((s) => {
        onData({ leads: s.docs.filter((d) => d.exists).map((d) => ({ ...(d.data() as object) }) as Lead) });
        confirm(s.metadata.fromCache);
      }, onErr),
      this.db.collection("templates").onSnapshot((s) => {
        const list = s.docs.filter((d) => d.exists).map((d) => ({ ...(d.data() as object) }) as Template);
        // An empty, unconfirmed (cached) answer doesn't mean nothing is stored — keep defaults until confirmed.
        onData({ templates: list.length ? list : null });
      }, onErr),
      this.db.doc("config/settings").onSnapshot((s) => {
        onData({ settings: s.exists ? ({ ...(s.data() as object) } as Settings) : null });
      }, onErr),
    ];
    return () => {
      clearTimeout(timer);
      unsubs.forEach((u) => u());
    };
  }

  putLead(lead: Lead) {
    // Keep each document well under the 256 KiB limit.
    const trimmed = { ...lead, activities: lead.activities.slice(0, 80) };
    return this.write(`leads/${lead.id}`, () => this.db.collection("leads").doc(lead.id).set(plain(trimmed)));
  }
  deleteLead(id: string) {
    return this.write(`leads/${id}`, () => this.db.collection("leads").doc(id).delete());
  }
  putTemplate(t: Template) {
    return this.write(`templates/${t.id}`, () => this.db.collection("templates").doc(t.id).set(plain(t)));
  }
  deleteTemplate(id: string) {
    return this.write(`templates/${id}`, () => this.db.collection("templates").doc(id).delete());
  }
  putSettings(s: Settings) {
    return this.write("config/settings", () => this.db.doc("config/settings").set(plain(s)));
  }
  putCard(id: string, dataUrl: string) {
    return this.write(`cards/${id}`, () => this.db.collection("cards").doc(id).set({ image: dataUrl }));
  }
  async getCard(id: string) {
    const snap = await this.db.collection("cards").doc(id).get();
    const img = snap.exists ? snap.data()?.image : null;
    return typeof img === "string" && img.startsWith("data:image/") ? img : null;
  }
  deleteCard(id: string) {
    return this.write(`cards/${id}`, () => this.db.collection("cards").doc(id).delete());
  }
}

function friendlyDbError(e?: DbError) {
  switch (e?.code) {
    case "invalid_argument":
      return "You have view-only access. Ask the owner to share this page with you as a Contributor to add or edit leads.";
    case "quota_exceeded":
      return "The team database is full. Export a backup and delete old leads to make room.";
    case "resource_exhausted":
      return "Too many changes at once — please wait a moment and try again.";
    case "revoked":
    case "not_granted":
      return "Lost connection to the team database. Reload the page.";
    default:
      return e?.message || "Could not reach the team database.";
  }
}

/* ═══════════════════════ Local (IndexedDB) ═══════════════════════ */

const DB_NAME = "sampark";
const STORES = ["leads", "templates", "cards", "kv"] as const;

export function idb(name = DB_NAME): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => {
      for (const s of STORES) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export type StoreName = (typeof STORES)[number];

export class LocalBackend implements Backend {
  kind: Backend["kind"] = "local";
  private mem = new Map<string, Map<string, unknown>>(STORES.map((s) => [s, new Map()]));
  /** Called after every local write (account mode queues it for the cloud). */
  onWrite?: (store: StoreName, key: string) => void;
  private emit?: (d: DataSnapshot) => void;
  constructor(private db: IDBDatabase | null) {}

  /* Raw access for the sync engine (no onWrite). */
  rawGet<T>(store: StoreName, key: string) { return this.get<T>(store, key); }
  rawPut(store: StoreName, key: string, value: unknown) { return this.put(store, key, value); }
  rawDel(store: StoreName, key: string) { return this.del(store, key); }
  async rawEntries(store: StoreName): Promise<[string, unknown][]> {
    if (!this.db) return [...(this.mem.get(store)?.entries() ?? [])];
    return new Promise((resolve, reject) => {
      const out: [string, unknown][] = [];
      const req = this.db!.transaction(store).objectStore(store).openCursor();
      req.onsuccess = () => { const c = req.result; if (c) { out.push([String(c.key), c.value]); c.continue(); } else resolve(out); };
      req.onerror = () => reject(req.error);
    });
  }

  /** Re-reads everything and pushes it to the app (after the cloud sent changes). */
  async refresh() {
    if (!this.emit) return;
    const [leads, templates, settings, profile] = await Promise.all([
      this.all<Lead>("leads"), this.all<Template>("templates"), this.get<Settings>("kv", "settings"), this.get<Profile>("kv", "profile"),
    ]);
    this.emit({ leads, templates: templates.length ? templates : null, settings: settings ?? null, profile: profile ?? null });
  }

  private async write(store: StoreName, key: string, value: unknown) { await this.put(store, key, value); this.onWrite?.(store, key); }
  private async remove(store: StoreName, key: string) { await this.del(store, key); this.onWrite?.(store, key); }

  private async all<T>(store: string): Promise<T[]> {
    if (!this.db) return [...(this.mem.get(store)?.values() ?? [])] as T[];
    return new Promise((resolve, reject) => {
      const req = this.db!.transaction(store).objectStore(store).getAll();
      req.onsuccess = () => resolve(req.result as T[]);
      req.onerror = () => reject(req.error);
    });
  }
  private async get<T>(store: string, key: string): Promise<T | undefined> {
    if (!this.db) return this.mem.get(store)?.get(key) as T | undefined;
    return new Promise((resolve, reject) => {
      const req = this.db!.transaction(store).objectStore(store).get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => reject(req.error);
    });
  }
  private async put(store: string, key: string, value: unknown) {
    if (!this.db) { this.mem.get(store)?.set(key, value); return; }
    await new Promise<void>((resolve, reject) => {
      const tx = this.db!.transaction(store, "readwrite");
      tx.objectStore(store).put(JSON.parse(JSON.stringify(value)), key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
  private async del(store: string, key: string) {
    if (!this.db) { this.mem.get(store)?.delete(key); return; }
    await new Promise<void>((resolve, reject) => {
      const tx = this.db!.transaction(store, "readwrite");
      tx.objectStore(store).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  subscribe(onData: (d: DataSnapshot) => void, onStatus: (s: BackendStatus) => void) {
    let live = true;
    this.emit = (d) => { if (live) onData(d); };
    (async () => {
      try {
        const [leads, templates, settings, profile] = await Promise.all([
          this.all<Lead>("leads"),
          this.all<Template>("templates"),
          this.get<Settings>("kv", "settings"),
          this.get<Profile>("kv", "profile"),
        ]);
        if (!live) return;
        leads.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        onData({ leads, templates: templates.length ? templates : null, settings: settings ?? null, profile: profile ?? null });
        onStatus({ stale: false, error: this.db ? undefined : "This browser blocks storage — data will be lost on reload. Export a backup." });
      } catch (e) {
        onStatus({ error: (e as Error).message });
      }
    })();
    return () => { live = false; };
  }

  putLead(lead: Lead) { return this.write("leads", lead.id, lead); }
  deleteLead(id: string) { return this.remove("leads", id); }
  putTemplate(t: Template) { return this.write("templates", t.id, t); }
  deleteTemplate(id: string) { return this.remove("templates", id); }
  putSettings(s: Settings) { return this.write("kv", "settings", s); }
  putProfile(p: Profile) { return this.write("kv", "profile", p); }
  putCard(id: string, dataUrl: string) { return this.write("cards", id, dataUrl); }
  async getCard(id: string) { return (await this.get<string>("cards", id)) ?? null; }
  deleteCard(id: string) { return this.remove("cards", id); }
}

/* ═══════════════════════ Connect ═══════════════════════ */

type ClaudeRuntime = { use: (name: string) => Promise<unknown> };

export function claudeRuntime(): ClaudeRuntime | null {
  const c = (globalThis as unknown as { claude?: ClaudeRuntime }).claude;
  return c && typeof c.use === "function" ? c : null;
}

export async function connectBackend(account?: { email: string } | null): Promise<Backend> {
  if (account) {
    const { connectAccount } = await import("./sync");
    return connectAccount(account.email);
  }
  // The claude.ai runtime may attach a moment after first paint.
  let runtime = claudeRuntime();
  for (let i = 0; !runtime && i < 6; i++) {
    await new Promise((r) => setTimeout(r, 150));
    runtime = claudeRuntime();
  }
  if (runtime) {
    const db = (await Promise.race([
      runtime.use("db").catch(() => null),
      new Promise((r) => setTimeout(() => r(null), 30000)),
    ])) as DbNamespace | null;
    if (db) return new CloudBackend(db);
  }
  try {
    return new LocalBackend(await idb());
  } catch {
    return new LocalBackend(null);
  }
}
