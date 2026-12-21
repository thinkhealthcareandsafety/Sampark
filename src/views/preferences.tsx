"use client";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Building2, CalendarDays, Check, Palette, Cloud, Copy, DatabaseBackup, Download, HardDrive, Heart, ScanLine, Save, Send, Upload, UserRound, X,
} from "lucide-react";
import { useData } from "@/components/data-provider";
import { TeamSenders } from "@/components/team-senders";
import { EventDetailsEditor } from "@/components/event-details";
import { Button, Field, PageHeader } from "@/components/ui";
import { copyText, saveFile } from "@/lib/files";
import type { Profile, Settings } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ACCENT_THEMES, getAccent, onAppearanceChange, setAccent, type AccentTheme } from "@/lib/theme";

function Appearance() {
  const [accent, setAccentState] = useState<AccentTheme>("ember");
  useEffect(() => {
    const sync = () => setAccentState(getAccent());
    sync();
    return onAppearanceChange(sync);
  }, []);
  return (
    <section className="tone-panel tone-brand rounded-[18px] p-5 sm:p-6 animate-slide-up">
      <h2 className="mb-1 flex items-center gap-2 text-lg font-bold"><Palette className="tone-text size-4" /> Appearance</h2>
      <p className="mb-4 text-sm text-slate-400">Pick the accent glow. Applies instantly, saved on this device.</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {ACCENT_THEMES.map((t) => {
          const active = t.id === accent;
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={active}
              onClick={() => { setAccent(t.id); toast.success(`${t.name} applied`); }}
              className={cn(
                "group relative overflow-hidden rounded-2xl border text-left transition",
                active ? "border-white/40 ring-2 ring-white/20" : "border-white/10 hover:border-white/25",
              )}
            >
              <div className="relative h-20 overflow-hidden" style={{ background: t.bg }}>
                <div className="absolute inset-x-3 top-4 h-9 rounded-sm opacity-90" style={{ background: `linear-gradient(90deg, transparent, ${t.swatch[0]} 40%, ${t.swatch[1]} 70%, ${t.swatch[2]})`, WebkitMaskImage: "repeating-linear-gradient(180deg,#000 0 2px,transparent 2px 5px)", maskImage: "repeating-linear-gradient(180deg,#000 0 2px,transparent 2px 5px)" }} />
                <div className="absolute -bottom-6 left-1/2 size-16 -translate-x-1/2 rounded-full blur-2xl" style={{ background: t.swatch[1], opacity: 0.45 }} />
                {active && <span className="absolute top-2 right-2 grid size-6 place-items-center rounded-full bg-white text-black"><Check className="size-3.5" /></span>}
              </div>
              <div className="bg-white/[0.03] px-3 py-2.5">
                <div className="text-sm font-semibold">{t.name}</div>
                <div className="truncate text-[11px] text-slate-400">{t.note}</div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}

export default function PreferencesPage() {
  const { settings, profile, mode, status, leads, saveSettings, saveProfile, exportBackup, importBackup } = useData();
  const [draft, setDraft] = useState<Settings>(settings);
  const [me, setMe] = useState<Profile>(profile);
  const [restoring, setRestoring] = useState(false);
  const [pasted, setPasted] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => setDraft(settings), [settings]);
  useEffect(() => setMe(profile), [profile]);

  const set = (k: keyof Settings) => (e: React.ChangeEvent<HTMLInputElement>) => setDraft({ ...draft, [k]: e.target.value });
  const setP = (k: keyof Profile) => (e: React.ChangeEvent<HTMLInputElement>) => setMe({ ...me, [k]: e.target.value });

  const save = async () => {
    saveProfile(me);
    await saveSettings(draft);
    toast.success("Preferences saved");
  };

  const backup = async () => {
    const json = await exportBackup();
    const name = `sampark-backup-${new Date().toISOString().slice(0, 10)}.json`;
    if (await saveFile(name, json, "application/json")) toast.success("Backup downloaded");
    else if (await copyText(json)) toast.success("Download blocked — backup copied to clipboard", { description: "Paste it into a text file to keep it." });
    else toast.error("Backup blocked by the browser");
  };

  const restore = async (json: string) => {
    setRestoring(true);
    try {
      const r = await importBackup(json);
      toast.success(`Restored ${r.leads} lead${r.leads === 1 ? "" : "s"} and ${r.templates} template${r.templates === 1 ? "" : "s"}`);
      setPasted("");
    } catch (e) {
      toast.error("Could not restore", { description: (e as Error).message });
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="max-w-4xl">
      <PageHeader title="Preferences" subtitle="Company details, your sender profile, app look, events and data backup." actions={<Button variant="primary" onClick={save}><Save className="size-4" /> Save changes</Button>} />

      <div className="space-y-5">
        <Appearance />

        <TeamSenders />

        <section className="tone-panel tone-sky rounded-[18px] p-5 sm:p-6 animate-slide-up">
          <h2 className="mb-1 flex items-center gap-2 font-bold"><UserRound className="tone-text size-4" /> You (the sender)</h2>
          <p className="mb-4 text-sm text-slate-500">Used to sign messages when no team member is chosen above.</p>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Your name"><input className="field" value={me.senderName} onChange={setP("senderName")} placeholder="Rahul Desai" /></Field>
            <Field label="Your phone / WhatsApp"><input className="field" value={me.senderPhone} onChange={setP("senderPhone")} placeholder="+91 98xxxxxxxx" /></Field>
            <Field label="Your email"><input className="field" type="email" value={me.senderEmail} onChange={setP("senderEmail")} placeholder="rahul@thinkhealth.in" /></Field>
          </div>
        </section>

        <section className="tone-panel tone-violet rounded-[18px] p-5 sm:p-6 animate-slide-up">
          <h2 className="mb-1 flex items-center gap-2 font-bold"><Building2 className="tone-text size-4" /> Company</h2>
          <p className="mb-4 text-sm text-slate-500">Shared by the whole team. These fill the placeholders in every template.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Company name"><input className="field" value={draft.companyName} onChange={set("companyName")} /></Field>
            <Field label="Company phone"><input className="field" value={draft.companyPhone} onChange={set("companyPhone")} placeholder="+91 22 xxxx xxxx" /></Field>
            <Field label="Website"><input className="field" value={draft.website} onChange={set("website")} placeholder="https://…" /></Field>
            <Field label="Brochure / catalogue link"><input className="field" value={draft.brochureLink} onChange={set("brochureLink")} placeholder="Free: a Google Drive share link" /></Field>
            <Field label="Default country code"><input className="field" value={draft.defaultCountryCode} onChange={set("defaultCountryCode")} placeholder="91" inputMode="numeric" /></Field>
          </div>
        </section>

        <section className="tone-panel tone-amber rounded-[18px] p-5 sm:p-6 animate-slide-up">
          <h2 className="mb-3 flex items-center gap-2 font-bold"><CalendarDays className="size-4 text-brand-600" /> Events</h2>
          <div className="flex flex-wrap gap-2">
            {draft.events.map((ev) => (
              <span key={ev} className={cn("inline-flex items-center gap-1.5 rounded-full py-1 pr-1.5 pl-3 text-xs font-semibold ring-1 ring-inset", ev === draft.currentEvent ? "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-500/30" : "ring-slate-200 dark:ring-slate-700")}>
                <button onClick={() => setDraft({ ...draft, currentEvent: ev })} title="Set as current">{ev}</button>
                <button onClick={() => setDraft({ ...draft, events: draft.events.filter((x) => x !== ev), currentEvent: draft.currentEvent === ev ? "" : draft.currentEvent })} className="grid size-5 place-items-center rounded-full hover:bg-slate-200 dark:hover:bg-slate-700" aria-label={`Remove ${ev}`}><X className="size-3" /></button>
              </span>
            ))}
            {!draft.events.length && <p className="text-sm text-slate-500">No events yet — add one from the top bar.</p>}
          </div>
          <p className="mt-3 text-xs text-slate-500">Click an event to make it the <b>current event</b> — every new lead is tagged with it. Remember to save.</p>
          {settings.events.length > 0 && (
            <div className="mt-5 space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div className="text-sm font-semibold">Venue &amp; date <span className="font-normal text-slate-500">— used in the follow-up (“…at Security 360 event held at Hyatt Regency, Pune, on 26 November 2026”). Saved automatically.</span></div>
              {settings.events.map((ev) => (
                <div key={ev} className="grid items-center gap-2 sm:grid-cols-[180px_1fr]">
                  <div className="truncate text-sm font-medium">{ev}</div>
                  <EventDetailsEditor event={ev} />
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="tone-panel tone-emerald rounded-[18px] p-5 sm:p-6 animate-slide-up">
          <h2 className="mb-1 flex items-center gap-2 font-bold"><DatabaseBackup className="tone-text size-4" /> Your data</h2>
          <div className={cn("mt-3 flex items-start gap-3 rounded-xl p-3 text-sm", mode === "cloud" || mode === "account" ? "bg-emerald-50 text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-100" : "bg-sky-50 text-sky-900 dark:bg-sky-500/10 dark:text-sky-100")}>
            {mode === "cloud" || mode === "account" ? <Cloud className="mt-0.5 size-4 shrink-0" /> : <HardDrive className="mt-0.5 size-4 shrink-0" />}
            <div>
              {mode === "account" ? (
                <>
                  <b>Backed up automatically.</b> Every lead, note and card photo is saved to your account in the cloud and synced to every phone or laptop you log in on. It also works offline; changes upload when you reconnect.
                  {status.syncError && <span className="mt-1 block text-amber-300">{status.syncError}</span>}
                </>
              ) : mode === "cloud" ? (
                <>
                  <b>Team cloud.</b> Leads sync live to everyone who opens this shared link{status.readOnly ? " — you currently have view-only access; ask the owner to make you an editor." : "."}
                </>
              ) : (
                <>
                  <b>Saved on this device.</b> Everything stays in this browser and works offline. To move leads to another phone or laptop, download a backup here and restore it there.
                </>
              )}
              <div className="mt-1 text-xs opacity-75">{leads.length} leads stored{mode === "account" && status.lastSyncAt ? ` · last backup ${new Date(status.lastSyncAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""}{mode === "account" && (status.pending ?? 0) > 0 ? ` · ${status.pending} waiting to upload` : ""}.</div>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <Button onClick={backup}><Download className="size-4" /> Download backup</Button>
            <Button onClick={() => fileRef.current?.click()} loading={restoring}><Upload className="size-4" /> Restore from file</Button>
            <input
              ref={fileRef} type="file" accept=".json,application/json" hidden
              onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) restore(await f.text()); }}
            />
            <Button variant="ghost" onClick={async () => (await copyText(await exportBackup())) ? toast.success("Backup copied") : toast.error("Copy blocked")}><Copy className="size-4" /> Copy backup</Button>
          </div>
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer text-slate-500 hover:text-slate-700 dark:hover:text-slate-300">Restore by pasting backup text</summary>
            <textarea value={pasted} onChange={(e) => setPasted(e.target.value)} rows={4} className="field mt-2 font-mono text-xs" placeholder='{"app":"sampark", …}' />
            <Button size="sm" className="mt-2" disabled={!pasted.trim()} loading={restoring} onClick={() => restore(pasted)}>Restore</Button>
          </details>
          <p className="mt-3 text-xs text-slate-500">Restoring merges: newer copies win and nothing is deleted.</p>
        </section>

        <section className="tone-panel tone-pink rounded-[18px] p-5 sm:p-6 animate-slide-up">
          <h2 className="mb-3 flex items-center gap-2 font-bold"><Heart className="size-4 text-brand-600" /> 100% free — how it works</h2>
          <div className="grid gap-3 text-sm sm:grid-cols-3">
            {[
              [ScanLine, "Card reading", "Text recognition and QR decoding run inside your browser. No paid AI, photos never uploaded."],
              [Send, "Follow-ups", "Messages open pre-filled in WhatsApp or Gmail — one tap to send from your own account. No paid APIs."],
              [Cloud, "Hosting & data", "A static app: free on Claude, Netlify, Cloudflare Pages or GitHub Pages. No server, no database bill."],
            ].map(([I, t, d]) => {
              const Icon = I as typeof Send;
              return (
                <div key={t as string} className="rounded-xl bg-slate-50 p-3.5 dark:bg-ink-950/80 dark:backdrop-blur-md">
                  <Icon className="size-4 text-brand-600" />
                  <div className="mt-2 font-semibold">{t as string}</div>
                  <div className="mt-0.5 text-slate-500 dark:text-slate-400">{d as string}</div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
