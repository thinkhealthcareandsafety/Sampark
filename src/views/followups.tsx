"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  BellRing, CalendarDays, CheckCheck, RotateCcw, Undo2, ChevronRight, Clock, Mail, MessageCircle, MessageCircleHeart, PartyPopper, Phone, Send, SkipForward, StickyNote, Trophy, XCircle,
} from "lucide-react";
import { useData } from "@/components/data-provider";
import { useRouter } from "@/components/router";
import { FollowUpComposer } from "@/components/followup-dialog";
import { SendPanel } from "@/components/send-panel";
import { ReminderChip, TemperatureChip, WinBackChip } from "@/components/lead-bits";
import { useLeadActions } from "@/components/lead-actions";
import { Avatar, Badge, Button, EmptyState, Modal, PageHeader, buttonClass } from "@/components/ui";
import { byPriority, dayFromToday, isReminderDue, isWinBackDue } from "@/lib/logic";
import { WIN_BACK_GAPS, type Lead } from "@/lib/types";
import { cn, normalizePhone, relativeTime } from "@/lib/utils";

type Tab = "new" | "due" | "winback";

/** One contacted lead that is due for a nudge: call / message, then log the outcome in one tap. */
function ReminderCard({ lead }: { lead: Lead }) {
  const { openLead, openFollowUp, ctx } = useData();
  const { markConverted, markLost, scheduleNext, scheduleOn } = useLeadActions();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const dateRef = useRef<HTMLInputElement>(null);
  const latestNote = lead.activities.find((a) => a.type === "note")?.text ?? lead.notes;
  const phone = normalizePhone(lead.phone, ctx.defaultCountryCode);

  const onDate = async (date: string) => {
    if (!date) return;
    setBusy(true);
    await scheduleOn(lead, date, note ? `Followed up: ${note}` : "Followed up — no decision yet");
    setNote("");
    setBusy(false);
  };

  const next = async (days: number) => {
    setBusy(true);
    await scheduleNext(lead, days, note ? `Followed up: ${note}` : "Followed up — no decision yet");
    setNote("");
    setBusy(false);
  };

  return (
    <article className="tone-card tone-reminder rounded-[18px] p-4 sm:p-5 animate-slide-up">
      <div className="flex items-start gap-3">
        <Avatar name={lead.name} />
        <div className="min-w-0 flex-1">
          <button onClick={() => openLead(lead.id)} className="block max-w-full truncate text-left font-bold hover:text-brand-600">{lead.name}</button>
          <div className="truncate text-sm text-slate-500">{[lead.title, lead.company].filter(Boolean).join(" · ") || lead.phone || lead.email}</div>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <ReminderChip lead={lead} />
            <TemperatureChip value={lead.temperature} />
            {lead.event && <Badge>{lead.event}</Badge>}
            <span className="inline-flex items-center gap-1 text-[11px] text-slate-400"><Clock className="size-3" />Last contact {relativeTime(lead.lastContactedAt ?? lead.updatedAt)} · {lead.followUpCount} follow-up{lead.followUpCount === 1 ? "" : "s"}</span>
          </div>
        </div>
      </div>

      {latestNote && (
        <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-sm whitespace-pre-wrap text-amber-950 dark:bg-amber-500/10 dark:text-amber-100">
          <StickyNote className="mr-1 inline size-3.5 align-[-2px] text-amber-600" />{latestNote}
        </p>
      )}

      {/* 1 — reach out */}
      <div className="mt-3 flex flex-wrap gap-2">
        <a href={phone ? `tel:+${phone}` : undefined} className={buttonClass("outline", "sm", !phone)}><Phone className="size-3.5" /> Call</a>
        <Button size="sm" variant="whatsapp" onClick={() => openFollowUp(lead.id)} disabled={!lead.phone}><MessageCircle className="size-3.5" /> WhatsApp</Button>
        <Button size="sm" variant="outline" onClick={() => openFollowUp(lead.id)} disabled={!lead.email}><Mail className="size-3.5" /> Email</Button>
      </div>

      {/* 2 — log the outcome */}
      <div className="tone-note mt-3 rounded-2xl p-3">
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="What happened? e.g. Asked for revised quote, decision next week"
          aria-label={`Outcome for ${lead.name}`}
          className="field py-2 text-sm"
        />
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs font-semibold text-slate-500">Follow up again:</span>
          {([[1, "Tomorrow"], [3, "3 days"], [7, "1 week"], [14, "2 weeks"]] as const).map(([d, label]) => (
            <Button key={d} size="sm" variant="secondary" disabled={busy} onClick={() => next(d)}>{label}</Button>
          ))}
          <span className="relative">
            <Button size="sm" variant="outline" disabled={busy} onClick={() => { const el = dateRef.current; if (!el) return; try { el.showPicker(); } catch { el.focus(); el.click(); } }} title="Pick a follow-up date">
              <CalendarDays className="size-3.5" /> Pick date
            </Button>
            <input
              ref={dateRef}
              type="date"
              min={dayFromToday(1)}
              tabIndex={-1}
              onChange={(e) => onDate(e.target.value)}
              aria-label={`Follow-up date for ${lead.name}`}
              className="pointer-events-none absolute bottom-0 left-0 h-px w-px opacity-0"
            />
          </span>
          <div className="flex-1" />
          <Button size="sm" variant="ghost" className="text-emerald-700 dark:text-emerald-400" onClick={() => markConverted(lead)}><Trophy className="size-3.5" /> Converted</Button>
          <Button size="sm" variant="ghost" className="text-slate-500" onClick={() => markLost(lead)}><XCircle className="size-3.5" /> Lost</Button>
        </div>
      </div>
    </article>
  );
}

/** A lost lead whose win-back follow-up is due (rounds after 1, 2 and 3 months). */
function WinBackCard({ lead }: { lead: Lead }) {
  const { openLead, openFollowUp, ctx } = useData();
  const { winBackOutcome } = useLeadActions();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const step = (lead.winBackStep ?? 0) + 1;
  const total = WIN_BACK_GAPS.length;
  const isFinal = step >= total;
  const lostReason = lead.activities.find((a) => a.type === "note" && a.text.startsWith("Lost"))?.text;
  const phone = normalizePhone(lead.phone, ctx.defaultCountryCode);

  const act = async (o: "reopen" | "later" | "stop") => {
    setBusy(true);
    await winBackOutcome(lead, o, note);
    setNote("");
    setBusy(false);
  };

  return (
    <article className="tone-card tone-winback rounded-[18px] p-4 sm:p-5 animate-slide-up">
      <div className="flex items-start gap-3">
        <Avatar name={lead.name} />
        <div className="min-w-0 flex-1">
          <button onClick={() => openLead(lead.id)} className="block max-w-full truncate text-left font-bold hover:text-brand-600">{lead.name}</button>
          <div className="truncate text-sm text-slate-500">{[lead.title, lead.company].filter(Boolean).join(" · ") || lead.phone || lead.email}</div>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <WinBackChip lead={lead} />
            {lead.event && <Badge>{lead.event}</Badge>}
            <span className="text-[11px] text-slate-400">{isFinal ? "Final win-back follow-up" : `Round ${step} of ${total}`}</span>
          </div>
        </div>
      </div>
      {lostReason && <p className="mt-3 rounded-xl bg-slate-100 px-3 py-2 text-sm text-slate-700 dark:bg-slate-800/60 dark:text-slate-200">{lostReason}</p>}

      <div className="mt-3 flex flex-wrap gap-2">
        <a href={phone ? `tel:+${phone}` : undefined} className={buttonClass("outline", "sm", !phone)}><Phone className="size-3.5" /> Call</a>
        <Button size="sm" variant="whatsapp" onClick={() => openFollowUp(lead.id)} disabled={!lead.phone}><MessageCircle className="size-3.5" /> WhatsApp</Button>
        <Button size="sm" variant="outline" onClick={() => openFollowUp(lead.id)} disabled={!lead.email}><Mail className="size-3.5" /> Email</Button>
      </div>

      <div className="tone-note mt-3 rounded-2xl p-3">
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="What did they say? e.g. Budget opens in April" aria-label={`Win-back outcome for ${lead.name}`} className="field py-2 text-sm" />
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <Button size="sm" variant="primary" disabled={busy} onClick={() => act("reopen")}><Undo2 className="size-3.5" /> Interested again</Button>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => act("later")}>
            {isFinal ? "Not interested: close" : `Not yet: try again in ${WIN_BACK_GAPS[step]} months`}
          </Button>
          <div className="flex-1" />
          {!isFinal && <Button size="sm" variant="ghost" className="text-slate-500" disabled={busy} onClick={() => act("stop")}>Stop win-back</Button>}
        </div>
      </div>
    </article>
  );
}

export default function FollowUpsPage() {
  const { leads, settings, ready, moveStage, openLead } = useData();
  const { go } = useRouter();
  const [event, setEvent] = useState("");
  // Whose leads to show (remembered on this device) when a list has been split between the team.
  const [person, setPersonState] = useState("");
  useEffect(() => { try { setPersonState(localStorage.getItem("sampark-today-person") ?? ""); } catch { /* storage unavailable */ } }, []);
  const setPerson = (v: string) => { setPersonState(v); try { localStorage.setItem("sampark-today-person", v); } catch { /* storage unavailable */ } };
  const owner = settings.senders.some((s) => s.name === person) ? person : "";
  const [sendIds, setSendIds] = useState<string[] | null>(null);
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab | null>(null);

  const today = dayFromToday();
  const queue = useMemo(
    () => leads.filter((l) => l.stage === "new" && (!event || l.event === event) && (!owner || l.owner === owner)).sort(byPriority),
    [leads, event, owner],
  );
  const due = useMemo(
    () => leads.filter((l) => isReminderDue(l, today) && (!event || l.event === event) && (!owner || l.owner === owner)).sort(byPriority),
    [leads, event, owner, today],
  );
  const winBack = useMemo(
    () => leads.filter((l) => isWinBackDue(l, today) && (!event || l.event === event) && (!owner || l.owner === owner)).sort(byPriority),
    [leads, event, owner, today],
  );
  const ordered = useMemo(() => [...queue.filter((l) => !skipped.has(l.id)), ...queue.filter((l) => skipped.has(l.id))], [queue, skipped]);
  const active: Tab = tab ?? (queue.length ? "new" : due.length ? "due" : winBack.length ? "winback" : "new");

  const todayStr = new Date().toDateString();
  const doneToday = leads.filter((l) => l.activities.some((a) => (a.type === "followup" || (a.type === "note" && a.text.startsWith("Followed up"))) && new Date(a.at).toDateString() === todayStr)).length;
  const total = doneToday + queue.length + due.length + winBack.length;

  // Keep a valid current lead selected; auto-advance when the current one leaves the queue.
  useEffect(() => {
    if (!ordered.length) { setCurrentId(null); return; }
    if (!currentId || !ordered.some((l) => l.id === currentId)) setCurrentId(ordered[0].id);
  }, [ordered, currentId]);

  const current = ordered.find((l) => l.id === currentId);

  const skip = () => {
    if (!current) return;
    setSkipped((s) => new Set(s).add(current.id));
    const idx = ordered.findIndex((l) => l.id === current.id);
    const next = ordered[idx + 1] ?? ordered[0];
    if (next && next.id !== current.id) setCurrentId(next.id);
  };

  return (
    <div>
      <PageHeader
        title="Today"
        subtitle="Everything that needs a follow-up today — hot leads first. Send, log what happened, and the next one comes up."
        actions={<>
          {settings.senders.length > 1 && (
            <select value={owner} onChange={(e) => setPerson(e.target.value)} aria-label="Whose leads" className="field w-auto py-2">
              <option value="">Everyone&apos;s leads</option>
              {settings.senders.map((s) => <option key={s.id} value={s.name}>{s.name}&apos;s leads</option>)}
            </select>
          )}
          <select value={event} onChange={(e) => setEvent(e.target.value)} className="field w-auto py-2">
            <option value="">All events</option>
            {settings.events.map((e) => <option key={e} value={e}>{e}</option>)}
          </select>
          {queue.length > 1 && <Button variant="primary" onClick={() => setSendIds(queue.map((l) => l.id))}><Send className="size-4" /> Send to all {queue.length}</Button>}
        </>}
      />

      {/* Progress */}
      {total > 0 && (
        <div className="tone-card tone-emerald mb-5 flex items-center gap-4 rounded-[18px] p-4 animate-slide-up">
          <div className="grid size-11 place-items-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10"><CheckCheck className="size-5" /></div>
          <div className="flex-1">
            <div className="flex justify-between text-sm">
              <span className="font-semibold">{doneToday} done today</span>
              <span className="text-slate-500">{queue.length + due.length + winBack.length} to go</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div className="h-full rounded-full bg-emerald-500 transition-all duration-700" style={{ width: `${(doneToday / total) * 100}%` }} />
            </div>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="no-scrollbar mb-5 flex max-w-full gap-1 overflow-x-auto rounded-2xl border border-white/[0.08] bg-black/40 p-1 backdrop-blur sm:inline-flex">
        {([["new", "First follow-up", MessageCircleHeart, queue.length], ["due", "Reminders due", BellRing, due.length], ["winback", "Win-back", RotateCcw, winBack.length]] as const).map(([id, label, Icon, n]) => (
          <button key={id} onClick={() => setTab(id)} className={cn("flex shrink-0 items-center gap-2 rounded-xl border border-transparent px-4 py-2 text-sm font-semibold transition", { new: "tone-new", due: "tone-reminder", winback: "tone-winback" }[id], active === id ? "tone-card text-white" : "text-slate-400 hover:text-slate-200")}>
            <Icon className="tone-text size-4" /> {label}
            <span className={cn("rounded-full px-1.5 text-[11px] font-bold", n ? "tone-bar text-black/80" : "bg-slate-700 text-slate-400")}>{n}</span>
          </button>
        ))}
      </div>

      {active === "winback" ? (
        ready && !winBack.length ? (
          <div className="surface">
            <EmptyState icon={RotateCcw} title="No win-back follow-ups due" text="When you mark a lead as Lost you can start a win-back plan: Sampark brings it back here after 1 month, then 2 months later, then a final time 3 months after that." action={<Button variant="outline" onClick={() => go("pipeline")}>View pipeline</Button>} />
          </div>
        ) : (
          <div className="grid gap-4 xl:grid-cols-2">{winBack.map((l) => <WinBackCard key={l.id} lead={l} />)}</div>
        )
      ) : active === "due" ? (
        ready && !due.length ? (
          <div className="surface">
            <EmptyState icon={PartyPopper} title="No reminders due today" text="Contacted leads come back here automatically: hot leads after 2 days, warm after 4, cold after 10." action={<Button variant="outline" onClick={() => go("pipeline")}>View pipeline</Button>} />
          </div>
        ) : (
          <div className="grid gap-4 xl:grid-cols-2">{due.map((l) => <ReminderCard key={l.id} lead={l} />)}</div>
        )
      ) : ready && !queue.length ? (
        <div className="surface">
          <EmptyState
            icon={leads.length ? PartyPopper : MessageCircleHeart}
            title={leads.length ? "Every new lead has been contacted 🎉" : "No leads to follow up yet"}
            text={leads.length ? (due.length ? `${due.length} reminder${due.length > 1 ? "s are" : " is"} due — switch to “Reminders due”.` : "New leads from scans and imports will appear here instantly.") : "Scan business cards or import a guest list — they'll line up here for follow-up."}
            action={due.length ? <Button variant="primary" onClick={() => setTab("due")}><BellRing className="size-4" /> Reminders due</Button> : <Button variant="primary" onClick={() => go(leads.length ? "pipeline" : "scan")}>{leads.length ? "View pipeline" : "Scan cards"}</Button>}
          />
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
          {/* Queue list */}
          <div className="tone-panel tone-new rounded-[18px] order-2 min-w-0 max-h-[70dvh] overflow-y-auto p-2 lg:order-1 animate-slide-up">
            {ordered.map((l, i) => (
              <button
                key={l.id}
                onClick={() => setCurrentId(l.id)}
                className={cn(
                  "flex w-full items-center gap-3 rounded-xl p-2.5 text-left transition",
                  l.id === currentId ? "tone-card tone-new" : "border border-transparent hover:bg-white/[0.04]",
                  skipped.has(l.id) && "opacity-50",
                )}
              >
                <span className="w-5 text-center text-xs font-bold text-slate-400 tabular-nums">{i + 1}</span>
                <Avatar name={l.name} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5"><span className="truncate text-sm font-semibold">{l.name}</span>{l.temperature === "hot" && <span title="Hot lead">🔥</span>}</div>
                  <div className="truncate text-xs text-slate-500">{l.company || l.phone || l.email}</div>
                </div>
                <span className="text-[10px] text-slate-400">{relativeTime(l.createdAt)}</span>
              </button>
            ))}
          </div>

          {/* Focus card */}
          {current && (
            <div key={current.id} className="tone-card tone-new order-1 min-w-0 rounded-[18px] p-4 sm:p-6 lg:order-2 animate-pop">
              <div className="mb-5 flex flex-wrap items-start gap-x-4 gap-y-2">
                <Avatar name={current.name} size="lg" />
                <div className="min-w-0 flex-1">
                  <button onClick={() => openLead(current.id)} className="truncate text-xl font-extrabold hover:text-brand-600">{current.name}</button>
                  <p className="truncate text-sm text-slate-500">{[current.title, current.company, current.city].filter(Boolean).join(" · ")}</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <TemperatureChip value={current.temperature} />
                    {current.event && <Badge>{current.event}</Badge>}
                    {current.interests.map((i) => <Badge key={i} className="bg-brand-50 text-brand-700 dark:bg-brand-500/10 dark:text-brand-300">{i}</Badge>)}
                  </div>
                  {current.notes && <p className="mt-2 text-sm text-slate-600 dark:text-slate-300"><StickyNote className="mr-1 inline size-3.5 align-[-2px] text-amber-600" />{current.notes}</p>}
                </div>
                <div className="flex w-full justify-end gap-1 sm:w-auto">
                  <Button variant="ghost" size="sm" onClick={skip} disabled={ordered.length < 2}><SkipForward className="size-4" /> Skip</Button>
                  <Button variant="ghost" size="sm" onClick={() => { moveStage([current.id], "contacted"); toast.success("Marked as contacted"); }} title="Already contacted another way">
                    <ChevronRight className="size-4" /> Mark done
                  </Button>
                </div>
              </div>
              <FollowUpComposer lead={current} compact />
            </div>
          )}
        </div>
      )}
      <Modal open={!!sendIds} onClose={() => setSendIds(null)} size="lg" title="Send follow-ups" subtitle="All emails at once, WhatsApp one tap at a time.">
        {sendIds && <SendPanel leadIds={sendIds} />}
      </Modal>
    </div>
  );
}
