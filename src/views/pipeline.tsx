"use client";
import { useBrochureBlock } from "@/components/use-mailer";
import { withBrochures } from "@/lib/mailer";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ArrowRight, RotateCcw, Check, ChevronLeft, ChevronRight, Clock, Kanban, MessageCircle, Search, Send, StickyNote, X } from "lucide-react";
import { useData } from "@/components/data-provider";
import { useLeadActions } from "@/components/lead-actions";
import { ReminderChip, TemperatureChip, WinBackChip } from "@/components/lead-bits";
import { byPriority, reminderDate } from "@/lib/logic";
import { Avatar, Button, EmptyState, PageHeader, STAGE_STYLE } from "@/components/ui";
import { BOARD_STAGES, STAGES, type Lead, type Stage } from "@/lib/types";
import { cn, compactINR, relativeTime, renderTemplate, waLink } from "@/lib/utils";
import { NavLink } from "@/components/router";
import { bestTemplate } from "@/lib/smart";

const COLUMNS = BOARD_STAGES.map((id) => STAGES.find((s) => s.id === id)!);
const HINTS: Partial<Record<Stage, string>> = {
  contacted: "Follow-up sent — in conversation",
  converted: "Became a customer",
  lost: "Win-back follow-ups after 1, 2 & 3 months",
};

/** Latest note on the card + inline "add note" — so the whole team knows where each lead stands. */
function CardNote({ lead, editing, setEditing }: { lead: Lead; editing: boolean; setEditing: (v: boolean) => void }) {
  const { updateLead } = useData();
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const latest = lead.activities.find((a) => a.type === "note" && !a.text.startsWith("Win-back plan started")) ?? (lead.notes ? { text: lead.notes, at: lead.createdAt } : undefined);

  const save = async () => {
    if (!text.trim()) return setEditing(false);
    setSaving(true);
    await updateLead(lead.id, { note: text });
    setSaving(false);
    setText("");
    setEditing(false);
    toast.success("Note added");
  };

  return (
    <div className="mt-2.5">
      {latest && !editing && (
        <button onClick={() => setEditing(true)} className="tone-note block w-full rounded-xl px-2.5 py-2 text-left text-xs text-slate-100" title="Add another note">
          <span className="line-clamp-3 whitespace-pre-wrap">
            <StickyNote className="tone-text mr-1 inline size-3 align-[-1px]" />{latest.text}
          </span>
          <span className="mt-1 block text-[10px] text-slate-400">{relativeTime(latest.at)}</span>
        </button>
      )}
      {editing ? (
        <form onSubmit={(e) => { e.preventDefault(); save(); }} className="space-y-1.5">
          <textarea
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); save(); }
              if (e.key === "Escape") { setText(""); setEditing(false); }
            }}
            rows={2}
            placeholder="e.g. Asked for quote — 40 staff CPR training in Jan"
            aria-label={`Note for ${lead.name}`}
            className="field resize-none py-2 text-xs"
          />
          <div className="flex justify-end gap-1.5">
            <Button type="button" size="sm" variant="ghost" onClick={() => { setText(""); setEditing(false); }}><X className="size-3.5" /> Cancel</Button>
            <Button type="submit" size="sm" variant="primary" loading={saving}><Check className="size-3.5" /> Save note</Button>
          </div>
        </form>
      ) : (
        !latest && (
          <button onClick={() => setEditing(true)} className="flex w-full items-center gap-1.5 rounded-xl border border-dashed border-slate-200 px-2.5 py-1.5 text-xs text-slate-400 transition hover:border-amber-300 hover:text-amber-700 dark:border-slate-700">
            <StickyNote className="size-3.5" /> Add a note
          </button>
        )
      )}
    </div>
  );
}

export default function PipelinePage() {
  const { leads, settings, ctx, templates, moveStage, openLead, openFollowUp, logFollowUp, ready, winBack } = useData();
  const { markConverted, markLost } = useLeadActions();
  const brochures = useBrochureBlock();
  const [q, setQ] = useState("");
  const [event, setEvent] = useState("");
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<Stage | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return leads.filter((l) =>
      (!event || l.event === event) &&
      (!s || [l.name, l.company, l.email, l.phone, l.city, l.title].some((v) => v?.toLowerCase().includes(s))),
    );
  }, [leads, q, event]);

  const columns = useMemo(() => {
    const map: Record<Stage, Lead[]> = { new: [], contacted: [], converted: [], lost: [] };
    for (const l of filtered) map[l.stage].push(l);
    // Contacted: soonest reminder first. Others: hot first.
    map.contacted.sort((a, b) => (reminderDate(a) ?? "").localeCompare(reminderDate(b) ?? "") || byPriority(a, b));
    map.converted.sort(byPriority);
    map.lost.sort(byPriority);
    return map;
  }, [filtered]);

  const move = async (lead: Lead, stage: Stage) => {
    if (lead.stage === stage) return;
    if (stage === "lost") return void markLost(lead);
    if (stage === "converted") return void markConverted(lead);
    await moveStage([lead.id], stage);
  };

  const drop = (stage: Stage) => {
    const lead = dragId ? leads.find((l) => l.id === dragId) : undefined;
    setDragId(null);
    setOver(null);
    if (lead) move(lead, stage);
  };

  const shift = (lead: Lead, dir: 1 | -1) => {
    const idx = BOARD_STAGES.indexOf(lead.stage) + dir;
    if (idx < 0 || idx >= BOARD_STAGES.length) return;
    move(lead, BOARD_STAGES[idx]);
  };

  if (ready && !leads.length) {
    return (
      <>
        <PageHeader title="Pipeline" />
        <div className="surface"><EmptyState icon={Kanban} title="Your pipeline is empty" text="Scan business cards or import a guest list to start filling your pipeline." action={<NavLink to="scan"><Button variant="primary">Scan cards</Button></NavLink>} /></div>
      </>
    );
  }

  const waiting = columns.new.length;

  return (
    <div>
      <PageHeader
        title="Pipeline"
        subtitle="Contacted → Converted or Lost. Drag cards between columns and keep a note on each lead."
        actions={
          <>
            <div className="relative">
              <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" className="field w-48 py-2 pl-9 sm:w-60" />
            </div>
            <select value={event} onChange={(e) => setEvent(e.target.value)} className="field w-auto py-2">
              <option value="">All events</option>
              {settings.events.map((e) => <option key={e} value={e}>{e}</option>)}
            </select>
          </>
        }
      />

      {waiting > 0 && (
        <NavLink to="followups" className="mb-4 flex items-center gap-3 rounded-2xl border border-blue-200 bg-blue-50/70 px-4 py-3 text-sm text-blue-900 transition hover:bg-blue-50 dark:border-blue-500/20 dark:bg-blue-500/10 dark:text-blue-100">
          <Send className="size-4 shrink-0 text-blue-600" />
          <span className="flex-1"><b>{waiting} new lead{waiting > 1 ? "s" : ""}</b> waiting for the first follow-up — they join the board as soon as they&apos;re contacted.</span>
          <span className="flex items-center gap-1 font-semibold">Follow-ups <ArrowRight className="size-4" /></span>
        </NavLink>
      )}

      <div className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-4 sm:mx-0 sm:px-0 lg:grid lg:grid-cols-3 lg:overflow-visible">
        {COLUMNS.map((stage, si) => {
          const st = STAGE_STYLE[stage.id];
          const Icon = st.icon;
          const items = columns[stage.id];
          const value = items.reduce((a, l) => a + (l.value ?? 0), 0);
          return (
            <section
              key={stage.id}
              data-stage={stage.id}
              onDragOver={(e) => { e.preventDefault(); setOver(stage.id); }}
              onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null); }}
              onDrop={() => drop(stage.id)}
              className={cn(
                "tone-panel flex w-[85vw] max-w-sm shrink-0 snap-center flex-col rounded-3xl p-3 transition-all sm:w-80 lg:w-auto lg:max-w-none animate-slide-up",
                st.tone,
                over === stage.id && "ring-2 ring-offset-2 ring-offset-ink-950 " + st.ring,
              )}
              style={{ animationDelay: `${si * 70}ms` }}
            >
              <header className="mb-3 flex items-center gap-2.5 px-2 pt-1">
                <span className="tone-icon grid size-8 place-items-center rounded-xl"><Icon className="size-4" /></span>
                <div className="flex-1">
                  <h2 className="tone-text text-sm font-bold">{stage.label}</h2>
                  <p className="text-[11px] text-slate-500">{HINTS[stage.id]}</p>
                </div>
                <div className="text-right">
                  <div className="text-lg font-extrabold tabular-nums">{items.length}</div>
                  {value > 0 && <div className="text-[10px] font-semibold text-slate-500">{compactINR(value)}</div>}
                </div>
              </header>
              <div className={cn("mx-2 mb-3 h-1 rounded-full", st.dot)} />

              <div className="flex min-h-40 flex-1 flex-col gap-2.5 lg:max-h-[calc(100dvh-300px)] lg:overflow-y-auto lg:pr-0.5">
                {items.map((l) => {
                  const idx = BOARD_STAGES.indexOf(l.stage);
                  return (
                    <article
                      key={l.id}
                      draggable={editingId !== l.id}
                      onDragStart={(e) => { setDragId(l.id); e.dataTransfer.effectAllowed = "move"; }}
                      onDragEnd={() => { setDragId(null); setOver(null); }}
                      className={cn(
                        "tone-card group rounded-2xl p-3.5 transition-all",
                        STAGE_STYLE[l.stage].tone,
                        editingId !== l.id && "cursor-grab hover:-translate-y-0.5 active:cursor-grabbing",
                        dragId === l.id && "rotate-2 opacity-50",
                      )}
                    >
                      <button onClick={() => openLead(l.id)} className="flex w-full items-start gap-3 text-left">
                        <Avatar name={l.name} size="sm" />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-bold">{l.name}</div>
                          <div className="truncate text-xs text-slate-500">{[l.title, l.company].filter(Boolean).join(" · ") || l.phone || l.email}</div>
                        </div>
                        {!!l.value && <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">{compactINR(l.value)}</span>}
                      </button>
                      {(l.temperature || l.stage === "contacted" || l.stage === "lost") && (
                        <div className="mt-2 flex flex-wrap items-center gap-1">
                          <TemperatureChip value={l.temperature} />
                          <ReminderChip lead={l} />
                          <WinBackChip lead={l} />
                          {l.stage === "lost" && l.winBackStep === undefined && (
                            <button onClick={() => { winBack(l.id, "start"); toast.success("Win-back plan started", { description: `${l.name}: follow-ups after 1, then 2, then 3 months` }); }} className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-bold text-violet-700 ring-1 ring-violet-300 ring-inset hover:bg-violet-50 dark:text-violet-300 dark:ring-violet-500/40 dark:hover:bg-violet-500/10">
                              <RotateCcw className="size-3" /> Start win-back
                            </button>
                          )}
                        </div>
                      )}
                      {l.interests.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-1">
                          {l.interests.slice(0, 2).map((i) => <span key={i} className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">{i}</span>)}
                          {l.interests.length > 2 && <span className="text-[10px] text-slate-400">+{l.interests.length - 2}</span>}
                        </div>
                      )}
                      <CardNote lead={l} editing={editingId === l.id} setEditing={(v) => setEditingId(v ? l.id : null)} />
                      <div className="mt-3 flex items-center gap-1 border-t border-white/[0.08] pt-2.5">
                        <span className="flex flex-1 items-center gap-1 truncate text-[11px] text-slate-400">
                          <Clock className="size-3" />{l.lastContactedAt ? `Contacted ${relativeTime(l.lastContactedAt)}` : `Added ${relativeTime(l.createdAt)}`}
                        </span>
                        <button onClick={() => setEditingId(l.id)} className="grid size-7 place-items-center rounded-lg text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-500/10" aria-label="Add note" title="Add note"><StickyNote className="size-3.5" /></button>
                        <button onClick={() => shift(l, -1)} disabled={idx <= 0} className="grid size-7 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 disabled:opacity-0 lg:opacity-0 lg:group-hover:opacity-100 dark:hover:bg-slate-800" aria-label="Move left"><ChevronLeft className="size-4" /></button>
                        <button onClick={() => shift(l, 1)} disabled={idx >= BOARD_STAGES.length - 1} className="grid size-7 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 disabled:opacity-0 lg:opacity-0 lg:group-hover:opacity-100 dark:hover:bg-slate-800" aria-label="Move right"><ChevronRight className="size-4" /></button>
                        {l.phone && (
                          <a href={waLink(l.phone, renderTemplate(withBrochures(bestTemplate(templates, "whatsapp", l)?.body ?? "", brochures), l, ctx), ctx.defaultCountryCode)} target="_blank" rel="noopener noreferrer" onClick={() => logFollowUp([l.id], "whatsapp")} title="Send the WhatsApp follow-up" className="grid size-7 place-items-center rounded-lg text-[#128C7E] hover:bg-[#25D366]/10 dark:text-[#25D366]" aria-label="WhatsApp"><MessageCircle className="size-4" /></a>
                        )}
                        <button onClick={() => openFollowUp(l.id)} className="grid size-7 place-items-center rounded-lg text-brand-600 hover:bg-brand-50 dark:hover:bg-brand-500/10" aria-label="Follow up"><Send className="size-3.5" /></button>
                      </div>
                    </article>
                  );
                })}
                {!items.length && (
                  <div className="grid flex-1 place-items-center rounded-2xl border-2 border-dashed border-[color-mix(in_oklab,var(--tone)_30%,transparent)] p-6 text-center text-xs text-slate-400">
                    {over === stage.id ? "Drop here" : "No leads here yet"}
                  </div>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
