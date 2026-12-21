"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { advanceWinBack, buildLeads, sanitizeSettings, startWinBack, stopWinBack, upsertTemplate, withEdits, withFollowUp, withStage } from "@/lib/logic";
import { DEFAULT_PROFILE, DEFAULT_SETTINGS, migrateTemplates } from "@/lib/seed";
import { connectBackend, type Backend, type BackendStatus } from "@/lib/storage";
import type { Channel, Lead, LeadInput, LeadSource, Profile, Settings, Stage, Template, WaSender } from "@/lib/types";

export interface CreateLeadsResponse {
  created: Lead[];
  /** Lead id for each input, in order (new lead or the existing duplicate). */
  ids: (string | undefined)[];
  duplicates: { input: LeadInput; existing: Pick<Lead, "id" | "name" | "company"> }[];
  invalid: number;
}

interface Store {
  ready: boolean;
  mode: "cloud" | "local" | "account" | "connecting";
  /** Logged-in account (account mode), else null. */
  account: { email: string; name: string } | null;
  status: BackendStatus;
  leads: Lead[];
  templates: Template[];
  settings: Settings;
  profile: Profile;
  /** Whose WhatsApp number this device sends from (picked on each phone / laptop), if chosen. */
  sender: WaSender | null;
  setSender: (id: string | null) => void;
  /** Give leads to team members: lead id → person's name. */
  assignOwners: (owners: Map<string, string>) => Promise<void>;
  /** settings + profile merged — what templates render with */
  ctx: Settings & Profile;
  openLeadId: string | null;
  followUpLeadId: string | null;
  openLead: (id: string | null) => void;
  openFollowUp: (id: string | null) => void;
  createLeads: (leads: LeadInput[], opts: { source: LeadSource; event?: string; skipDuplicates?: boolean }) => Promise<CreateLeadsResponse>;
  updateLead: (id: string, patch: Partial<LeadInput> & { note?: string }) => Promise<Lead | undefined>;
  moveStage: (ids: string[], stage: Stage) => Promise<void>;
  /** Mark lost with a reason, optionally starting the 1 → 2 → 3-month win-back plan. */
  markLost: (id: string, reason: string, winBack: boolean) => Promise<void>;
  winBack: (id: string, action: "start" | "advance" | "stop", outcome?: string) => Promise<void>;
  deleteLeads: (ids: string[]) => Promise<void>;
  setEvent: (ids: string[], event: string) => Promise<void>;
  logFollowUp: (ids: string[], channel: Channel, opts?: { auto?: boolean }) => Promise<void>;
  saveTemplate: (t: Partial<Template>) => Promise<Template>;
  deleteTemplate: (id: string) => Promise<void>;
  saveSettings: (s: Partial<Settings>) => Promise<void>;
  saveProfile: (p: Partial<Profile>) => void;
  getCardImage: (id: string) => Promise<string | null>;
  exportBackup: () => Promise<string>;
  importBackup: (json: string) => Promise<{ leads: number; templates: number }>;
}

const Ctx = createContext<Store | null>(null);
const PROFILE_KEY = "sampark-profile";

function loadProfile(key: string): Profile {
  try {
    return { ...DEFAULT_PROFILE, ...JSON.parse(localStorage.getItem(key) || "{}") };
  } catch {
    return DEFAULT_PROFILE;
  }
}

export function DataProvider({ children, account = null }: { children: ReactNode; account?: { email: string; name: string } | null }) {
  const backendRef = useRef<Backend | null>(null);
  // Each account keeps its own sender details on a shared device.
  const profileKey = account ? `${PROFILE_KEY}-${account.email}` : PROFILE_KEY;
  const [mode, setMode] = useState<Store["mode"]>("connecting");
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState<BackendStatus>({});
  const [leads, setLeads] = useState<Lead[]>([]);
  const [storedTemplates, setStoredTemplates] = useState<Template[] | null>(null);
  const [storedSettings, setStoredSettings] = useState<Settings | null>(null);
  const [profile, setProfile] = useState<Profile>(DEFAULT_PROFILE);
  const [openLeadId, openLead] = useState<string | null>(null);
  const [followUpLeadId, openFollowUp] = useState<string | null>(null);

  const templates = useMemo(() => migrateTemplates(storedTemplates), [storedTemplates]);
  const settings = useMemo(() => ({ ...DEFAULT_SETTINGS, ...(storedSettings ?? {}) }), [storedSettings]);
  // Kept per device, not synced: three people can share one login, each on their own phone.
  const senderKey = `sampark-sender${account ? `-${account.email}` : ""}`;
  const [senderId, setSenderId] = useState<string | null>(null);
  useEffect(() => { try { setSenderId(localStorage.getItem(senderKey)); } catch { /* storage unavailable */ } }, [senderKey]);
  const sender = useMemo(() => settings.senders.find((s) => s.id === senderId) ?? null, [settings.senders, senderId]);
  const ctx = useMemo(() => ({ ...settings, ...profile, ...(sender ? { senderName: sender.name, senderPhone: sender.phone } : {}) }), [settings, profile, sender]);

  // Keep latest values for async callbacks.
  const latest = useRef({ leads, templates, storedTemplates, settings, profile, me: ctx.senderName });
  latest.current = { leads, templates, storedTemplates, settings, profile, me: ctx.senderName };

  useEffect(() => {
    const local = loadProfile(profileKey);
    // New account on this device: sign messages with the account name until the rep edits it.
    setProfile(account && !local.senderName ? { ...local, senderName: account.name, senderEmail: local.senderEmail || account.email } : local);
    let unsub: (() => void) | undefined;
    let cancelled = false;
    connectBackend(account).then((b) => {
      if (cancelled) return;
      backendRef.current = b;
      setMode(b.kind);
      unsub = b.subscribe(
        (d) => {
          if (d.leads) setLeads([...d.leads].sort((a, b2) => b2.createdAt.localeCompare(a.createdAt)));
          if (d.templates !== undefined) setStoredTemplates(d.templates);
          if (d.settings !== undefined) setStoredSettings(d.settings);
          if (d.profile) {
            const synced = d.profile;
            setProfile((p) => {
              const next = { ...p, ...synced };
              try { localStorage.setItem(profileKey, JSON.stringify(next)); } catch { /* ignore */ }
              return next;
            });
          }
          if (d.leads) setReady(true);
        },
        (s) => {
          setStatus((prev) => ({ ...prev, ...s }));
          if (s.stale || s.error) setReady(true);
        },
      );
    });
    return () => { cancelled = true; unsub?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account?.email]);

  const backend = () => {
    if (!backendRef.current) throw new Error("Still connecting — try again in a moment");
    return backendRef.current;
  };

  const fail = useCallback((e: unknown, what = "Could not save") => {
    const msg = (e as Error)?.message ?? String(e);
    if ((e as { code?: string })?.code === "invalid_argument") setStatus((s) => ({ ...s, readOnly: true }));
    toast.error(what, { description: msg });
  }, []);

  /** Optimistically apply lead changes, then persist each. */
  const commitLeads = useCallback(async (changed: Lead[], removedIds: string[] = []) => {
    const map = new Map(changed.map((l) => [l.id, l]));
    const apply = (prev: Lead[]) => {
      const kept = prev.filter((l) => !removedIds.includes(l.id)).map((l) => map.get(l.id) ?? l);
      const added = changed.filter((l) => !prev.some((p) => p.id === l.id));
      return [...added, ...kept];
    };
    // Visible to the very next action too (save → send → log can happen before React re-renders).
    latest.current = { ...latest.current, leads: apply(latest.current.leads) };
    setLeads(apply);
    const b = backend();
    await Promise.all([...changed.map((l) => b.putLead(l)), ...removedIds.flatMap((id) => [b.deleteLead(id), b.deleteCard(id).catch(() => undefined)])]);
  }, []);

  const ensureEvents = useCallback(async (events: (string | undefined)[]) => {
    const s = latest.current.settings;
    const missing = [...new Set(events.filter((e): e is string => !!e && !s.events.includes(e)))];
    if (!missing.length) return;
    const next = sanitizeSettings(s, { events: [...s.events, ...missing] });
    setStoredSettings(next);
    await backend().putSettings(next).catch(() => undefined);
  }, []);

  const store = useMemo<Store>(() => ({
    ready, mode, account, status, leads, templates, settings, profile, sender, ctx, openLeadId, followUpLeadId, openLead, openFollowUp,

    setSender(id) {
      setSenderId(id);
      try { if (id) localStorage.setItem(senderKey, id); else localStorage.removeItem(senderKey); } catch { /* storage unavailable */ }
    },

    async assignOwners(owners) {
      const changed = latest.current.leads.filter((l) => owners.has(l.id) && l.owner !== owners.get(l.id)).map((l) => withEdits(l, { owner: owners.get(l.id) }));
      try { await commitLeads(changed); } catch (e) { fail(e, "Could not split the list"); throw e; }
    },

    async createLeads(inputs, opts) {
      const res = buildLeads(inputs, latest.current.leads, { ...opts, owner: latest.current.me });
      try {
        await commitLeads(res.created);
        await Promise.all(res.cards.map((c) => backend().putCard(c.id, c.image).catch(() => undefined)));
        await ensureEvents([opts.event, ...res.created.map((l) => l.event)]);
      } catch (e) {
        fail(e);
        throw e;
      }
      return { created: res.created, ids: res.ids, duplicates: res.duplicates, invalid: res.invalid };
    },

    async updateLead(id, patch) {
      const lead = latest.current.leads.find((l) => l.id === id);
      if (!lead) return;
      const next = withEdits(lead, patch);
      try {
        await commitLeads([next]);
        await ensureEvents([next.event]);
        return next;
      } catch (e) { fail(e); }
    },

    async moveStage(ids, stage) {
      const changed = latest.current.leads.filter((l) => ids.includes(l.id) && l.stage !== stage).map((l) => withStage(l, stage));
      try { await commitLeads(changed); } catch (e) { fail(e, "Could not move lead"); }
    },

    async markLost(id, reason, plan) {
      const lead = latest.current.leads.find((l) => l.id === id);
      if (!lead) return;
      let next = withEdits(lead, { stage: "lost", note: reason ? `Lost: ${reason}` : "Lost" });
      if (plan) next = startWinBack(next);
      try { await commitLeads([next]); } catch (e) { fail(e); }
    },

    async winBack(id, action, outcome) {
      const lead = latest.current.leads.find((l) => l.id === id);
      if (!lead) return;
      const next = action === "start" ? startWinBack(lead) : action === "advance" ? advanceWinBack(lead, outcome) : stopWinBack(lead);
      try { await commitLeads([next]); } catch (e) { fail(e); }
    },

    async deleteLeads(ids) {
      try { await commitLeads([], ids); } catch (e) { fail(e, "Could not delete"); }
    },

    async setEvent(ids, event) {
      const changed = latest.current.leads.filter((l) => ids.includes(l.id)).map((l) => withEdits(l, { event }));
      try {
        await commitLeads(changed);
        await ensureEvents([event]);
      } catch (e) { fail(e); }
    },

    async logFollowUp(ids, channel, opts) {
      const by = latest.current.me || undefined;
      const changed = latest.current.leads.filter((l) => ids.includes(l.id)).map((l) => withFollowUp(l, channel, by, opts?.auto));
      try { await commitLeads(changed); } catch (e) { fail(e, "Could not log follow-up"); }
    },

    async saveTemplate(t) {
      const { list, changed, saved } = upsertTemplate(latest.current.templates, t);
      // First edit on built-in defaults: store the whole set so nothing disappears.
      const toWrite = latest.current.storedTemplates ? changed : list;
      setStoredTemplates(list);
      try {
        await Promise.all(toWrite.map((x) => backend().putTemplate(x)));
      } catch (e) { fail(e); throw e; }
      return saved;
    },

    async deleteTemplate(id) {
      const cur = latest.current.templates;
      const t = cur.find((x) => x.id === id);
      if (!t) return;
      let list = cur.filter((x) => x.id !== id);
      const changed: Template[] = [];
      if (t.isDefault) {
        const next = list.find((x) => x.channel === t.channel);
        if (next) {
          const y = { ...next, isDefault: true };
          list = list.map((x) => (x.id === y.id ? y : x));
          changed.push(y);
        }
      }
      const materialize = !latest.current.storedTemplates;
      setStoredTemplates(list);
      try {
        const b = backend();
        if (materialize) await Promise.all(list.map((x) => b.putTemplate(x)));
        else await Promise.all(changed.map((x) => b.putTemplate(x)));
        await b.deleteTemplate(id);
      } catch (e) { fail(e); }
    },

    async saveSettings(patch) {
      const next = sanitizeSettings(latest.current.settings, patch);
      setStoredSettings(next);
      try { await backend().putSettings(next); } catch (e) { fail(e, "Could not save settings"); }
    },

    saveProfile(patch) {
      const next = { ...latest.current.profile, ...patch };
      setProfile(next);
      try { localStorage.setItem(profileKey, JSON.stringify(next)); } catch { /* storage unavailable: keep in memory */ }
      backendRef.current?.putProfile?.(next).catch(() => undefined);
    },

    async getCardImage(id) {
      try { return await backend().getCard(id); } catch { return null; }
    },

    async exportBackup() {
      const { leads: ls, templates: ts, settings: s } = latest.current;
      return JSON.stringify({ app: "sampark", version: 2, exportedAt: new Date().toISOString(), settings: s, templates: ts, leads: ls }, null, 2);
    },

    async importBackup(json) {
      const data = JSON.parse(json) as { app?: string; leads?: Lead[]; templates?: Template[]; settings?: Settings };
      if (data.app !== "sampark" || !Array.isArray(data.leads)) throw new Error("This doesn't look like a Sampark backup file");
      const current = new Map(latest.current.leads.map((l) => [l.id, l]));
      // Merge: keep whichever copy of a lead was updated most recently.
      const incoming = data.leads.filter((l) => l && l.id && l.name && (!current.has(l.id) || current.get(l.id)!.updatedAt < l.updatedAt));
      await commitLeads(incoming);
      let tCount = 0;
      if (Array.isArray(data.templates) && data.templates.length) {
        const mine = new Map(latest.current.templates.map((t) => [t.id, t]));
        const newer = data.templates.filter((t) => t?.id && (!mine.has(t.id) || mine.get(t.id)!.updatedAt < t.updatedAt));
        const list = [...latest.current.templates.filter((t) => !newer.some((n) => n.id === t.id)), ...newer];
        setStoredTemplates(list);
        await Promise.all((latest.current.storedTemplates ? newer : list).map((t) => backend().putTemplate(t)));
        tCount = newer.length;
      }
      if (data.settings) {
        const merged = sanitizeSettings(latest.current.settings, { ...data.settings, events: [...latest.current.settings.events, ...(data.settings.events ?? [])] });
        setStoredSettings(merged);
        await backend().putSettings(merged);
      }
      return { leads: incoming.length, templates: tCount };
    },
  }), [profileKey, senderKey, sender, ready, mode, account, status, leads, templates, settings, profile, ctx, openLeadId, followUpLeadId, commitLeads, ensureEvents, fail]);

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function useData() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useData must be used inside <DataProvider>");
  return ctx;
}
