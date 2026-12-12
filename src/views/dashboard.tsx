"use client";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import {
  ArrowRight, CalendarDays, Clock, FileSpreadsheet, Flame, MessageCircleHeart, ScanLine, Send, Sparkles, Trophy, UserPlus, Users,
} from "lucide-react";
import { useData } from "@/components/data-provider";
import { LogoCube } from "@/components/logo-cube";
import { NavLink } from "@/components/router";
import { Avatar, Button, STAGE_STYLE, StageBadge } from "@/components/ui";
import { STAGES, type LeadInput } from "@/lib/types";
import { cn, compactINR, relativeTime } from "@/lib/utils";
import { byPriority, dayFromToday, isReminderDue, isWinBackDue } from "@/lib/logic";
import { SetupChecklist } from "@/components/setup-checklist";
import { ReminderChip, TemperatureChip, WinBackChip } from "@/components/lead-bits";

const SAMPLE: LeadInput[] = [
  { name: "Dr. Ananya Rao", title: "Medical Superintendent", company: "Sunrise Multispeciality Hospital", phone: "+91 98200 11223", email: "ananya.rao@example.com", city: "Pune", interests: ["AED Devices", "CPR Training"], value: 180000 },
  { name: "Rohit Mehta", title: "HR Manager", company: "Infinity Tech Parks Pvt Ltd", phone: "+91 98111 22334", email: "rohit.mehta@example.com", city: "Mumbai", interests: ["Corporate Workshop", "First Aid Training"] },
  { name: "Sister Mary Joseph", title: "Principal", company: "St. Xavier's High School", phone: "+91 97000 33445", city: "Thane", interests: ["CPR Training", "First Aid Kits"], value: 45000 },
  { name: "Vikram Singh", title: "EHS Head", company: "Bharat Steel Industries", phone: "+91 99300 44556", email: "vikram.s@example.com", city: "Nagpur", interests: ["Safety Equipment", "AED Training"], value: 320000 },
  { name: "Neha Kapoor", title: "Admin Lead", company: "Greenleaf Residency Society", phone: "+91 98760 55667", city: "Navi Mumbai", interests: ["AED Devices"] },
];

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

function formatDuration(ms: number) {
  const m = ms / 60000;
  if (m < 60) return `${Math.max(1, Math.round(m))} min`;
  const h = m / 60;
  if (h < 48) return `${h.toFixed(h < 10 ? 1 : 0)} hrs`;
  return `${Math.round(h / 24)} days`;
}

export default function Dashboard() {
  const { leads, settings, profile, ready, createLeads, openLead, openFollowUp } = useData();
  const [hover, setHover] = useState<number | null>(null);
  const [seeding, setSeeding] = useState(false);

  const stats = useMemo(() => {
    const by = { new: 0, contacted: 0, converted: 0, lost: 0 } as Record<string, number>;
    let followUps = 0, pipelineValue = 0, wonValue = 0;
    const responseTimes: number[] = [];
    const events = new Map<string, { leads: number; converted: number; won: number }>();
    const todayKey = dayFromToday();
    let due = 0;
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const days = Array.from({ length: 14 }, (_, i) => {
      const d = new Date(today); d.setDate(d.getDate() - (13 - i));
      return { date: d, count: 0 };
    });

    for (const l of leads) {
      by[l.stage]++;
      followUps += l.followUpCount;
      if (l.value) { if (l.stage === "converted") wonValue += l.value; else if (l.stage !== "lost") pipelineValue += l.value; }
      if (l.event) {
        const e = events.get(l.event) ?? { leads: 0, converted: 0, won: 0 };
        e.leads++;
        if (l.stage === "converted") { e.converted++; e.won += l.value ?? 0; }
        events.set(l.event, e);
      }
      if (isReminderDue(l, todayKey) || isWinBackDue(l, todayKey)) due++;
      const firstFU = [...l.activities].reverse().find((a) => a.type === "followup");
      if (firstFU) responseTimes.push(new Date(firstFU.at).getTime() - new Date(l.createdAt).getTime());
      const created = new Date(l.createdAt); created.setHours(0, 0, 0, 0);
      const idx = Math.round((created.getTime() - days[0].date.getTime()) / 86400000);
      if (idx >= 0 && idx < 14) days[idx].count++;
    }
    responseTimes.sort((a, b) => a - b);
    const median = responseTimes.length ? responseTimes[Math.floor(responseTimes.length / 2)] : null;
    const todayCount = days[13].count;
    return {
      by, followUps, pipelineValue, wonValue, median, days, todayCount, due, action: by.new + due,
      conversion: leads.length ? Math.round((by.converted / leads.length) * 100) : 0,
      topEvents: [...events.entries()].sort((a, b) => b[1].leads - a[1].leads).slice(0, 5),
    };
  }, [leads]);

  const maxDay = Math.max(1, ...stats.days.map((d) => d.count));
  const todayKey = dayFromToday();
  const hot = leads.filter((l) => l.stage === "new" || isReminderDue(l, todayKey) || isWinBackDue(l, todayKey)).sort(byPriority).slice(0, 6);

  const seed = async () => {
    setSeeding(true);
    try {
      await createLeads(SAMPLE.map((s) => ({ ...s, event: "Demo: Safety Expo 2026" })), { source: "manual" });
      toast.success("Sample leads added — explore the pipeline!");
    } finally {
      setSeeding(false);
    }
  };

  if (!ready) return <DashboardSkeleton />;

  if (!leads.length) {
    return (
      <div className="space-y-6 animate-slide-up">
        <SetupChecklist />
        <section className="relative isolate min-h-[460px] overflow-hidden pt-6 pb-10 sm:pt-10">
          <p className="text-base font-light text-slate-300/80 sm:text-lg">Less admin, more closing</p>
          <div className="hairline mt-5 h-px w-full" />
          <div className="relative mt-10 max-w-2xl">
            <h1 className="text-[2.7rem] leading-[1.02] font-light tracking-[-0.035em] text-slate-50 sm:text-[4.4rem]">Every business card,<br />followed up in minutes</h1>
            <p className="mt-6 max-w-md text-[15px] leading-relaxed font-light text-slate-300">Scan cards or import a guest list — Sampark reads the details, sends your WhatsApp &amp; email follow-ups with brochures, and tracks every lead until it converts.</p>
            <div className="mt-9 flex flex-wrap gap-3">
              <NavLink to="scan" className="inline-flex h-12 items-center gap-2 rounded-full brand-gradient px-7 font-medium text-white shadow-[0_10px_30px_-8px_var(--brand-glow)] transition hover:brightness-110"><ScanLine className="size-5" /> Scan business cards</NavLink>
              <NavLink to="import" className="inline-flex h-12 items-center gap-2 rounded-full border border-white/20 bg-black/30 px-7 font-medium text-white backdrop-blur transition hover:bg-white/10"><FileSpreadsheet className="size-5" /> Import guest list</NavLink>
            </div>
          </div>
          <div className="absolute top-0 bottom-0 left-[64%] hidden w-px bg-white/[0.08] lg:block" />
          <LogoCube className="absolute top-[46px] left-[64%] hidden -translate-x-1/2 lg:block" />
        </section>
        <div className="grid gap-4 sm:grid-cols-3">
          {[
            [ScanLine, "Capture", "Snap one card or a whole table of cards — names, numbers & emails are read for you."],
            [Send, "Auto follow-up", "Your pre-drafted message goes out on WhatsApp or email right away."],
            [Trophy, "Convert", "Reminders bring every lead back until it's Converted or Lost."],
          ].map(([Icon, t, d], i) => {
            const I = Icon as typeof Send;
            return (
              <div key={i} className={cn("tone-card relative overflow-hidden rounded-[18px] p-6 animate-slide-up", ["tone-blue", "tone-whatsapp", "tone-amber"][i])} style={{ animationDelay: `${i * 80}ms` }}>
                <span className="font-display pointer-events-none absolute top-4 right-5 text-sm font-light text-slate-500">0{i + 1}</span>
                <span className="tone-icon grid size-11 place-items-center rounded-full"><I className="size-5" /></span>
                <div className="font-display mt-4 text-xl font-normal tracking-tight">{t as string}</div>
                <p className="mt-1 text-sm text-slate-400">{d as string}</p>
              </div>
            );
          })}
        </div>
        <div className="text-center">
          <Button variant="ghost" onClick={seed} loading={seeding}>or load 5 sample leads to explore</Button>
        </div>
      </div>
    );
  }

  const kpis = [
    { label: "Total leads", value: leads.length, sub: `+${stats.todayCount} today`, icon: Users, box: "tone-blue", tone: "text-slate-900 dark:text-white" },
    { label: "Action today", value: stats.action, sub: stats.action ? `${stats.by.new} new · ${stats.due} reminders & win-backs` : "All caught up 🎉", icon: Flame, box: "tone-brand", href: "followups" as const, tone: stats.action ? "text-brand-600 dark:text-brand-400" : "text-slate-900 dark:text-white" },
    { label: "Median response time", value: stats.median != null ? formatDuration(stats.median) : "—", sub: "capture → first follow-up", icon: Clock, box: "tone-violet", tone: "text-slate-900 dark:text-white" },
    { label: "Conversion rate", value: `${stats.conversion}%`, sub: `${stats.by.converted} converted${stats.wonValue ? ` · ${compactINR(stats.wonValue)}` : ""}`, icon: Trophy, box: "tone-emerald", tone: "text-slate-900 dark:text-white" },
  ];

  return (
    <div className="space-y-6">
      <SetupChecklist />
      <section className="relative isolate overflow-hidden pt-2 pb-4 animate-slide-up">
        <p className="text-base font-light text-slate-300/80">{greeting()}, {profile.senderName.split(" ")[0] || "team"}</p>
        <div className="hairline mt-4 h-px w-full" />
        <div className="absolute top-0 bottom-0 left-[72%] hidden w-px bg-white/[0.07] xl:block" />
        <LogoCube size={64} className="absolute top-[16px] left-[72%] hidden -translate-x-1/2 xl:block" />
      <div className="relative mt-8 flex flex-col gap-6 xl:max-w-[62%]">
        <div className="max-w-3xl">
          <h1 className="text-[2.1rem] leading-[1.04] font-light tracking-[-0.035em] text-slate-50 sm:text-[3.4rem]">
            {stats.action ? <>You have <span className="text-gradient">{stats.action} follow-up{stats.action > 1 ? "s" : ""}</span> to do today</> : "Your pipeline at a glance"}
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <NavLink to="import"><Button variant="outline" className="bg-black/30"><FileSpreadsheet className="size-4" /> Import</Button></NavLink>
          {stats.action > 0 && <NavLink to="followups"><Button variant="primary"><MessageCircleHeart className="size-4" /> Start today&apos;s follow-ups</Button></NavLink>}
        </div>
      </div>
      </section>

      {/* KPI tiles */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        {kpis.map((k, i) => {
          const inner = (
            <div className={cn("tone-card group h-full rounded-[18px] p-4 transition sm:p-5 animate-slide-up", k.box)} style={{ animationDelay: `${i * 60}ms` }}>
              <div className="flex items-center justify-between">
                <span className="tone-text text-xs font-semibold">{k.label}</span>
                <span className="tone-icon grid size-8 place-items-center rounded-lg"><k.icon className="size-4" /></span>
              </div>
              <div className={cn("font-display mt-3 text-4xl font-light tracking-[-0.03em] tabular-nums sm:text-5xl", k.tone)}>{k.value}</div>
              <div className="mt-1 flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                {k.sub}{k.href && <ArrowRight className="size-3 transition group-hover:translate-x-0.5" />}
              </div>
            </div>
          );
          return k.href ? <NavLink key={k.label} to={k.href}>{inner}</NavLink> : <div key={k.label}>{inner}</div>;
        })}
      </div>

      <div className="grid gap-4 lg:grid-cols-5 [&>*]:min-w-0">
        {/* Leads captured — 14 days */}
        <div className="tone-panel tone-blue rounded-[18px] p-5 lg:col-span-3 animate-slide-up">
          <div className="flex items-baseline justify-between">
            <h2 className="tone-text font-bold">Leads captured</h2>
            <span className="text-xs text-slate-500">Last 14 days</span>
          </div>
          <div className="relative mt-6 h-44">
            <div className="absolute inset-0 flex flex-col justify-between">
              {[0, 1, 2].map((i) => <div key={i} className="border-t border-dashed border-slate-100 dark:border-slate-800" />)}
            </div>
            <div className="relative flex h-full items-end gap-[2px]">
              {stats.days.map((d, i) => (
                <div
                  key={i}
                  className="group relative flex h-full flex-1 cursor-default items-end justify-center"
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                >
                  <div
                    className={cn("w-full max-w-7 rounded-t-[4px] transition-all duration-500", hover === i ? "bg-brand-700" : "bg-brand-500 dark:bg-brand-500/90", d.count === 0 && "bg-slate-200 dark:bg-slate-800")}
                    style={{ height: d.count ? `${Math.max(6, (d.count / maxDay) * 100)}%` : "3px" }}
                  />
                  {hover === i && (
                    <div className="pointer-events-none absolute bottom-full mb-2 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs whitespace-nowrap text-white shadow-lg animate-pop dark:bg-white dark:text-slate-900">
                      <b>{d.count}</b> lead{d.count === 1 ? "" : "s"} · {d.date.toLocaleDateString(undefined, { day: "numeric", month: "short" })}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
          <div className="mt-2 flex justify-between text-[11px] text-slate-400">
            <span>{stats.days[0].date.toLocaleDateString(undefined, { day: "numeric", month: "short" })}</span>
            <span>Today</span>
          </div>
        </div>

        {/* Pipeline breakdown */}
        <div className="tone-panel tone-violet rounded-[18px] p-5 lg:col-span-2 animate-slide-up">
          <div className="flex items-baseline justify-between">
            <h2 className="tone-text font-bold">Pipeline</h2>
            <NavLink to="pipeline" className="text-xs font-semibold text-brand-600 hover:underline">Open board →</NavLink>
          </div>
          <div className="mt-6 flex h-3 gap-[2px] overflow-hidden rounded-full">
            {STAGES.map((s) => stats.by[s.id] > 0 && (
              <div key={s.id} className={cn("h-full transition-all duration-700 first:rounded-l-full last:rounded-r-full", STAGE_STYLE[s.id].dot)} style={{ width: `${(stats.by[s.id] / leads.length) * 100}%` }} title={`${s.label}: ${stats.by[s.id]}`} />
            ))}
          </div>
          <div className="mt-5 space-y-2">
            {STAGES.map((s) => {
              const Icon = STAGE_STYLE[s.id].icon;
              return (
                <div key={s.id} className={cn("tone-card flex items-center gap-3 rounded-xl px-3 py-2", STAGE_STYLE[s.id].tone)}>
                  <span className="tone-icon grid size-8 place-items-center rounded-lg"><Icon className="size-4" /></span>
                  <div className="flex-1">
                    <div className="text-sm font-semibold">{s.label}</div>
                    <div className="text-xs text-slate-500">{s.hint}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-lg font-extrabold tabular-nums">{stats.by[s.id]}</div>
                    <div className="text-[11px] text-slate-400 tabular-nums">{Math.round((stats.by[s.id] / leads.length) * 100)}%</div>
                  </div>
                </div>
              );
            })}
          </div>
          {stats.pipelineValue > 0 && (
            <div className="mt-4 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800/50 dark:text-slate-300">
              Open pipeline value: <b className="text-slate-900 dark:text-white">{compactINR(stats.pipelineValue)}</b>
            </div>
          )}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-5 [&>*]:min-w-0">
        {/* Hot leads */}
        <div className="tone-panel tone-brand rounded-[18px] p-5 lg:col-span-3">
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="tone-text flex items-center gap-2 font-bold"><Flame className="size-4" /> Follow up next</h2>
            <NavLink to="followups" className="text-xs font-semibold text-brand-600 hover:underline">Today →</NavLink>
          </div>
          {hot.length ? (
            <ul className="space-y-2">
              {hot.map((l) => (
                <li key={l.id} className={cn("tone-card flex items-center gap-3 rounded-xl px-3 py-2.5 transition", STAGE_STYLE[l.stage].tone)}>
                  <button onClick={() => openLead(l.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                    <Avatar name={l.name} size="sm" />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold">{l.name}</div>
                      <div className="truncate text-xs text-slate-500">{[l.company, l.event].filter(Boolean).join(" · ")}</div>
                    </div>
                  </button>
                  <span className="hidden items-center gap-1 sm:flex">
                    <TemperatureChip value={l.temperature} />
                    {l.stage === "new" ? <span className="text-xs text-slate-400">New · {relativeTime(l.createdAt)}</span> : l.stage === "lost" ? <WinBackChip lead={l} /> : <ReminderChip lead={l} />}
                  </span>
                  <Button size="sm" variant="primary" onClick={() => openFollowUp(l.id)}><Send className="size-3.5" /> Follow up</Button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="py-8 text-center text-sm text-slate-500"><Sparkles className="mx-auto mb-2 size-6 text-emerald-500" />Everyone has been followed up. Great work!</div>
          )}
        </div>

        {/* Events */}
        <div className="tone-panel tone-emerald rounded-[18px] p-5 lg:col-span-2">
          <h2 className="tone-text mb-1 flex items-center gap-2 font-bold"><CalendarDays className="size-4" /> Event results</h2>
          <p className="mb-4 text-xs text-slate-500">Which events turn cards into orders.</p>
          {stats.topEvents.length ? (
            <div className="space-y-2">
              {stats.topEvents.map(([ev, e]) => (
                <NavLink key={ev} to="leads" params={{ event: ev }} className="tone-card tone-emerald group block rounded-xl px-3 py-2.5">
                  <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
                    <span className="truncate font-medium group-hover:text-brand-600">{ev}</span>
                    <span className="shrink-0 text-xs text-slate-500"><b className="text-slate-900 tabular-nums dark:text-white">{e.leads}</b> leads · <b className="text-emerald-600 tabular-nums">{Math.round((e.converted / e.leads) * 100)}%</b> won{e.won ? ` · ${compactINR(e.won)}` : ""}</span>
                  </div>
                  <div className="flex h-1.5 gap-[2px] overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div className="h-full rounded-full bg-emerald-500 transition-all duration-700" style={{ width: `${(e.converted / stats.topEvents[0][1].leads) * 100}%` }} />
                    <div className="h-full rounded-full bg-slate-400 transition-all duration-700 dark:bg-slate-500" style={{ width: `${((e.leads - e.converted) / stats.topEvents[0][1].leads) * 100}%` }} />
                  </div>
                </NavLink>
              ))}
            </div>
          ) : (
            <p className="text-sm text-slate-500">Set a <b>current event</b> (top bar) and every new lead gets tagged automatically.</p>
          )}
          <div className="mt-5 grid grid-cols-2 gap-2">
            <NavLink to="scan"><Button variant="outline" size="sm" className="w-full"><ScanLine className="size-3.5" /> Scan</Button></NavLink>
            <NavLink to="leads" params={{ add: "1" }}><Button variant="outline" size="sm" className="w-full"><UserPlus className="size-3.5" /> Add lead</Button></NavLink>
          </div>
        </div>
      </div>

      {/* Recent */}
      <div className="tone-panel tone-sky rounded-[18px] p-5">
        <h2 className="tone-text mb-3 font-bold">Recently added</h2>
        <div className="no-scrollbar -mx-1 flex gap-3 overflow-x-auto px-1 pb-1">
          {leads.slice(0, 10).map((l) => (
            <button key={l.id} onClick={() => openLead(l.id)} className={cn("tone-card w-56 shrink-0 rounded-2xl p-3.5 text-left transition", STAGE_STYLE[l.stage].tone)}>
              <div className="flex items-center gap-2.5">
                <Avatar name={l.name} size="sm" />
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold">{l.name}</div>
                  <div className="truncate text-xs text-slate-500">{l.company || l.title || "—"}</div>
                </div>
              </div>
              <div className="mt-3 flex items-center justify-between">
                <StageBadge stage={l.stage} />
                <span className="text-[11px] text-slate-400">{relativeTime(l.createdAt)}</span>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <div className="h-10 w-2/3 animate-pulse rounded-xl bg-slate-200/70 dark:bg-slate-800" />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <div key={i} className="h-28 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800" />)}
      </div>
      <div className="h-64 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800" />
    </div>
  );
}
