"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  CalendarDays, Check, ChevronDown, Cloud, CloudOff, Eye, FileSpreadsheet, FileText, HardDrive, HeartPulse, Kanban, LayoutDashboard,
  Loader2, LogOut, Menu, MessageCircleHeart, Plus, ScanLine, SlidersHorizontal, Users, X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { pushCardFiles } from "@/lib/card-inbox";
import { dayFromToday, isReminderDue, isWinBackDue } from "@/lib/logic";
import { useData } from "./data-provider";
import { NavLink, useRouter, type View } from "./router";
import { LeadDrawer } from "./lead-drawer";
import { FollowUpDialog } from "./followup-dialog";
import { getAccent, setAccent } from "@/lib/theme";
import { FlowField } from "@/components/flow-field";
import { EventDetailsEditor } from "./event-details";
import { logout } from "@/lib/auth";
import { useDialog } from "./dialogs";

const NAV: { href: View; label: string; icon: typeof LayoutDashboard }[] = [
  { href: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "scan", label: "Scan Cards", icon: ScanLine },
  { href: "import", label: "Import List", icon: FileSpreadsheet },
  { href: "pipeline", label: "Pipeline", icon: Kanban },
  { href: "leads", label: "All Leads", icon: Users },
  { href: "followups", label: "Today", icon: MessageCircleHeart },
  { href: "templates", label: "Templates", icon: FileText },
  { href: "preferences", label: "Preferences", icon: SlidersHorizontal },
];

/** Where the data lives right now — shown so reps know whether the team sees their leads. */
function StorageBadge({ full }: { full?: boolean }) {
  const { mode, status } = useData();
  const info =
    mode === "connecting" ? { icon: Loader2, label: "Connecting…", hint: "Opening your data", tone: "text-slate-500", spin: true }
    : mode === "account" && status.syncing && !status.lastSyncAt ? { icon: Loader2, label: "Backing up…", hint: "Syncing with your account", tone: "text-sky-400", spin: true }
    : mode === "account" && status.syncError ? { icon: CloudOff, label: (status.pending ?? 0) > 0 ? `${status.pending} waiting to back up` : "Not synced", hint: status.syncError, tone: "text-amber-400" }
    : mode === "account" ? { icon: Cloud, label: (status.pending ?? 0) > 0 ? "Backing up…" : "Backed up", hint: "Saved to your account and synced to all your devices", tone: "text-emerald-400" }
    : status.error ? { icon: CloudOff, label: "Sync problem", hint: status.error, tone: "text-amber-700 dark:text-amber-400" }
    : mode === "cloud" && status.readOnly ? { icon: Eye, label: "View only", hint: "Ask the owner for edit access to add leads", tone: "text-amber-700 dark:text-amber-400" }
    : mode === "cloud" && status.stale ? { icon: CloudOff, label: "Offline", hint: "Showing the last saved copy — changes sync when you reconnect", tone: "text-amber-700 dark:text-amber-400" }
    : mode === "cloud" ? { icon: Cloud, label: "Team cloud", hint: "Shared live with everyone who has this link", tone: "text-emerald-700 dark:text-emerald-400" }
    : { icon: HardDrive, label: "This device", hint: "Saved in this browser — use Preferences › Backup to move data", tone: "text-sky-700 dark:text-sky-400" };
  const Icon = info.icon;
  return (
    <NavLink to="preferences" title={info.hint} className={cn("flex items-center gap-2 rounded-lg text-xs font-semibold", info.tone, full ? "px-1 py-1" : "")}>
      <Icon className={cn("size-3.5 shrink-0", info.spin && "animate-spin")} />
      <span>{info.label}</span>
      {full && <span className="ml-auto truncate text-[10px] font-medium text-slate-400">{mode === "cloud" ? "live" : mode === "local" ? "offline-ready" : mode === "account" && status.lastSyncAt ? `synced ${timeAgo(status.lastSyncAt)}` : ""}</span>}
    </NavLink>
  );
}

const timeAgo = (t: number) => { const s = Math.round((Date.now() - t) / 1000); return s < 60 ? "just now" : s < 3600 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`; };

/** Logged-in account + log out (account mode only). */
function AccountBox() {
  const { account, status } = useData();
  const dialog = useDialog();
  if (!account) return null;
  const out = async () => {
    const waiting = status.pending ?? 0;
    if (!(await dialog.confirm({ title: "Log out?", text: waiting ? `${waiting} change(s) haven't backed up yet — they will be uploaded next time you log in on this device.` : "Your leads stay safe in your account. Log in again on any device to see them.", confirmLabel: "Log out" }))) return;
    logout();
  };
  return (
    <div className="mt-3 flex items-center gap-2 border-t border-white/[0.06] pt-3">
      <div className="brand-gradient grid size-7 shrink-0 place-items-center rounded-full text-[11px] font-bold text-white">{account.name.slice(0, 1).toUpperCase()}</div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-xs font-semibold text-slate-200">{account.name}</div>
        <div className="truncate text-[10px] text-slate-500">{account.email}</div>
      </div>
      <button onClick={out} className="grid size-7 place-items-center rounded-lg text-slate-500 hover:bg-white/[0.06] hover:text-rose-300" aria-label="Log out" title="Log out"><LogOut className="size-3.5" /></button>
    </div>
  );
}

function useAccentSync() {
  // Re-assert the saved accent after hydration (the pre-paint script handles first paint).
  useEffect(() => { setAccent(getAccent()); }, []);
}

function Logo({ compact }: { compact?: boolean }) {
  return (
    <NavLink to="dashboard" className="flex items-center gap-2.5">
      <div className="relative grid size-10 place-items-center rounded-2xl brand-gradient shadow-[0_8px_24px_-6px_var(--brand-glow)]">
        <HeartPulse className="size-5 text-white" strokeWidth={2.4} />
      </div>
      {!compact && (
        <div className="leading-tight">
          <div className="font-display text-xl font-medium tracking-tight">Sampark</div>
          <div className="text-[9px] font-semibold tracking-[0.1em] whitespace-nowrap text-slate-500 uppercase">Think Health Care & Safety</div>
        </div>
      )}
    </NavLink>
  );
}

function EventSwitcher({ className }: { className?: string }) {
  const { settings, saveSettings } = useData();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");

  const choose = (event: string) => {
    saveSettings({ currentEvent: event });
    setOpen(false);
    setDraft("");
  };

  return (
    <div className={cn("relative", className)}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex h-10 max-w-[220px] items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-4 text-sm font-medium backdrop-blur transition hover:border-white/20 hover:bg-white/[0.07]"
      >
        <span className="relative flex size-2">
          {settings.currentEvent && <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" />}
          <span className={cn("relative inline-flex size-2 rounded-full", settings.currentEvent ? "bg-emerald-500" : "bg-slate-300")} />
        </span>
        <span className="truncate">{settings.currentEvent || "Set current event"}</span>
        <ChevronDown className="size-4 shrink-0 text-slate-400" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute right-0 z-40 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-white/10 bg-ink-900/95 p-2 shadow-[var(--shadow-lift)] backdrop-blur-xl animate-pop">
            <div className="px-2 pt-1 pb-2 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              New leads are tagged with
            </div>
            <form
              onSubmit={(e) => { e.preventDefault(); if (draft.trim()) choose(draft.trim()); }}
              className="mb-1 flex gap-1.5 px-1"
            >
              <input autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="e.g. Safety Expo Mumbai 2026" className="field py-2" />
              <button className="grid size-10 shrink-0 place-items-center rounded-full brand-gradient text-white"><Plus className="size-4" /></button>
            </form>
            <div className="max-h-64 overflow-y-auto">
              {settings.events.map((ev) => (
                <button key={ev} onClick={() => choose(ev)} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-800">
                  <CalendarDays className="size-4 text-slate-400" />
                  <span className="flex-1 truncate">{ev}</span>
                  {ev === settings.currentEvent && <Check className="size-4 text-brand-600" />}
                </button>
              ))}
              {settings.currentEvent && (
                <div className="mt-1 border-t border-slate-100 px-1 pt-2.5 pb-1 dark:border-slate-800">
                  <div className="mb-1.5 px-1 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">Venue &amp; date of {settings.currentEvent}</div>
                  <EventDetailsEditor event={settings.currentEvent} compact />
                </div>
              )}
              {settings.currentEvent && (
                <button onClick={() => choose("")} className="mt-1 w-full rounded-lg px-2.5 py-2 text-left text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
                  Clear current event
                </button>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { view, go } = useRouter();
  const { leads } = useData();
  const scanInputRef = useRef<HTMLInputElement>(null);
  useAccentSync();
  const [moreOpen, setMoreOpen] = useState(false);
  const today = dayFromToday();
  const pending = leads.filter((l) => l.stage === "new" || isReminderDue(l, today) || isWinBackDue(l, today)).length;

  // Header "Scan card": open the camera / photo picker right away (from any page), then read on the Scan page.
  const onScanFiles = (files: FileList | null) => {
    const list = [...(files ?? [])];
    if (!list.length) return;
    pushCardFiles(list);
    if (view !== "scan") go("scan");
  };

  useEffect(() => setMoreOpen(false), [view]);

  const isActive = (href: View) => view === href;

  return (
    <div className="min-h-dvh">
      <FlowField />
      {/* ── Desktop sidebar ── */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-white/[0.07] bg-black/45 backdrop-blur-xl lg:flex">
        <div className="px-5 pt-6 pb-9"><Logo /></div>
        <div className="px-6 pb-2 text-[10px] font-semibold tracking-[0.18em] text-slate-600 uppercase">Workspace</div>
        <nav className="flex-1 space-y-1 px-3">
          {NAV.map(({ href, label, icon: Icon }) => (
            <NavLink
              key={href}
              to={href}
              className={cn(
                "group relative flex items-center gap-3 rounded-full px-4 py-2.5 text-sm font-medium transition-all",
                isActive(href)
                  ? "brand-gradient text-white shadow-[0_8px_24px_-8px_var(--brand-glow)]"
                  : "text-slate-400 hover:bg-white/[0.05] hover:text-white",
              )}
            >
              <Icon className={cn("size-[18px]", isActive(href) ? "text-white" : "text-slate-500 group-hover:text-slate-200")} />
              <span className="flex-1">{label}</span>
              {href === "followups" && pending > 0 && (
                <span className={cn("rounded-full px-1.5 py-0.5 text-[10px] font-bold", isActive(href) ? "bg-white/25 text-white" : "bg-brand-500 text-white")}>{pending}</span>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="m-3 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4">
          <div className="text-[10px] font-semibold tracking-[0.18em] text-slate-500 uppercase">Data</div>
          <div className="mt-1.5"><StorageBadge full /></div>
          <div className="mt-1 text-[10px] leading-snug text-slate-500">100% free · card reading runs on your device</div>
          <AccountBox />
        </div>
      </aside>

      {/* ── Top bar ── */}
      <header className="sticky top-0 z-20 border-b border-white/[0.06] bg-[color-mix(in_oklab,var(--bg)_70%,transparent)] backdrop-blur-xl lg:ml-64">
        <div className="mx-auto flex h-16 max-w-[1400px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <div className="lg:hidden"><Logo compact /></div>
          <div className="hidden items-center gap-4 lg:flex">
            <div suppressHydrationWarning className="text-sm font-medium text-slate-400">
              {new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}
            </div>
          </div>
          <div className="hidden sm:block lg:hidden"><StorageBadge /></div>
          <div className="flex items-center gap-2">
            <EventSwitcher />
            <button
              type="button"
              onClick={() => scanInputRef.current?.click()}
              className="hidden h-10 items-center gap-2 rounded-full brand-gradient px-5 text-sm font-semibold text-white shadow-[0_8px_24px_-6px_var(--brand-glow)] transition hover:brightness-110 sm:flex"
            >
              <ScanLine className="size-4" /> Scan card
            </button>
            <input
              ref={scanInputRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              data-testid="header-scan-input"
              onChange={(e) => { onScanFiles(e.target.files); e.target.value = ""; }}
            />
          </div>
        </div>
      </header>

      <main className="lg:ml-64">
        <div className="mx-auto max-w-[1400px] px-4 pt-6 pb-28 sm:px-6 lg:px-8 lg:pb-12">{children}</div>
      </main>

      {/* ── Mobile bottom nav ── */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-white/[0.07] bg-[color-mix(in_oklab,var(--bg)_85%,transparent)] pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden">
        <div className="mx-auto grid h-16 max-w-md grid-cols-5 items-center">
          {[NAV[0], NAV[3]].map(({ href, label, icon: Icon }) => (
            <NavLink key={href} to={href} className={cn("flex flex-col items-center gap-0.5 text-[10px] font-semibold", isActive(href) ? "text-brand-600 dark:text-brand-400" : "text-slate-500")}>
              <Icon className="size-5" />{label.split(" ")[0]}
            </NavLink>
          ))}
          <NavLink to="scan" className="-mt-7 flex flex-col items-center" aria-label="Scan card">
            <span className="grid size-14 place-items-center rounded-full brand-gradient text-white shadow-[0_10px_24px_-6px_var(--brand-glow)] ring-4 ring-[var(--bg)]">
              <ScanLine className="size-6" />
            </span>
          </NavLink>
          <NavLink to="followups" className={cn("relative flex flex-col items-center gap-0.5 text-[10px] font-semibold", isActive("followups") ? "text-brand-600 dark:text-brand-400" : "text-slate-500")}>
            <MessageCircleHeart className="size-5" />Today
            {pending > 0 && <span className="absolute -top-1 right-3 rounded-full bg-brand-600 px-1.5 text-[9px] font-bold text-white">{pending}</span>}
          </NavLink>
          <button onClick={() => setMoreOpen(true)} className="flex flex-col items-center gap-0.5 text-[10px] font-semibold text-slate-500">
            <Menu className="size-5" />More
          </button>
        </div>
      </nav>

      {moreOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm animate-fade-in" onClick={() => setMoreOpen(false)} />
          <div className="absolute inset-x-0 bottom-0 rounded-t-3xl border-t border-white/10 bg-ink-900 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] animate-slide-up">
            <div className="mb-3 flex items-center justify-between px-2">
              <span className="font-bold">Menu</span>
              <button onClick={() => setMoreOpen(false)} className="grid size-9 place-items-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"><X className="size-5" /></button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {NAV.map(({ href, label, icon: Icon }) => (
                <NavLink key={href} to={href} className={cn("flex flex-col items-center gap-2 rounded-2xl border p-3 text-xs font-semibold", isActive(href) ? "border-brand-200 bg-brand-50 text-brand-700 dark:border-brand-500/30 dark:bg-brand-500/10 dark:text-brand-300" : "border-slate-200 dark:border-slate-800")}>
                  <Icon className="size-5" />{label}
                </NavLink>
              ))}
            </div>
            <div className="mt-3 flex justify-center rounded-xl border border-slate-200 py-2.5 dark:border-slate-800"><StorageBadge /></div>
            <div className="px-1"><AccountBox /></div>
          </div>
        </div>
      )}

      <LeadDrawer />
      <FollowUpDialog />
    </div>
  );
}
