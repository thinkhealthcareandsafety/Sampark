"use client";
import { useMemo, useRef, useState, useEffect } from "react";
import { toast } from "sonner";
import { Check, Loader2, Mail, MessageCircle, PencilLine, Send, Smartphone, Square, UsersRound } from "lucide-react";
import type { Channel, Lead } from "@/lib/types";
import { cn, isValidEmail, relativeTime } from "@/lib/utils";
import { useData } from "./data-provider";
import { useRouter } from "./router";
import { useAutoEmail, useMailStatus, useWhatsAppLink } from "./use-mailer";
import { Avatar, Button, buttonClass } from "./ui";

export const lastSent = (lead: Lead, channel: Channel) => lead.activities.find((a) => a.type === "followup" && a.channel === channel);

/** "Sending as": which team member (and WhatsApp number) this device sends from. */
export function SenderPicker({ className }: { className?: string }) {
  const { settings, sender, setSender, openFollowUp } = useData();
  const { go } = useRouter();
  if (!settings.senders.length) {
    return (
      <button type="button" onClick={() => { openFollowUp(null); go("preferences"); }} className={cn("inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-white", className)}>
        <UsersRound className="size-3.5" /> Add your team&apos;s WhatsApp numbers
      </button>
    );
  }
  return (
    <label className={cn("inline-flex min-w-0 items-center gap-2 text-xs text-slate-400", className)}>
      <Smartphone className="size-3.5 shrink-0 text-emerald-500" /> <span className="shrink-0">Sending as</span>
      <select
        value={sender?.id ?? ""}
        onChange={(e) => setSender(e.target.value || null)}
        aria-label="Sending as"
        className={cn("field w-auto min-w-0 max-w-60 py-1.5 text-xs font-semibold", !sender && "border-amber-500/60 text-amber-300")}
      >
        <option value="">Choose who&apos;s sending</option>
        {settings.senders.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.phone}</option>)}
      </select>
    </label>
  );
}

function SentTick({ lead, channel }: { lead: Lead; channel: Channel }) {
  const a = lastSent(lead, channel);
  if (!a) return null;
  return (
    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-500" title={`${a.text} · ${new Date(a.at).toLocaleString()}`}>
      <Check className="size-3" /> {channel === "whatsapp" ? "WhatsApp" : "Email"} {relativeTime(a.at)}
    </span>
  );
}

/** Send now: WhatsApp + email buttons for one saved lead, with live "sent" ticks. */
export function LeadSendButtons({ lead, busy }: { lead: Lead; busy?: boolean }) {
  const { logFollowUp, openFollowUp } = useData();
  const { ready: mailReady } = useMailStatus();
  const sendAutoEmail = useAutoEmail();
  const waLinkFor = useWhatsAppLink();
  const [sending, setSending] = useState(false);
  const href = waLinkFor(lead);
  const hasEmail = isValidEmail(lead.email);
  const waSent = !!lastSent(lead, "whatsapp"), mailSent = !!lastSent(lead, "email");

  const email = async () => {
    if (!mailReady) return openFollowUp(lead.id);
    setSending(true);
    const r = await sendAutoEmail([lead]);
    setSending(false);
    if (r.failed.length) toast.error(`Email to ${lead.name} not sent`, { description: r.failed[0].error });
    else if (r.sent.length) toast.success(`Email sent to ${lead.name}`, { description: "With the brochures attached" });
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <SentTick lead={lead} channel="whatsapp" />
      <SentTick lead={lead} channel="email" />
      {href ? (
        <a href={href} target="_blank" rel="noopener noreferrer" onClick={() => logFollowUp([lead.id], "whatsapp")} className={buttonClass(waSent ? "outline" : "whatsapp", "sm")}>
          <MessageCircle className="size-3.5" /> {waSent ? "Again" : "WhatsApp"}
        </a>
      ) : (
        <Button size="sm" variant="outline" onClick={() => openFollowUp(lead.id)} title="No mobile number yet"><MessageCircle className="size-3.5" /> Add number</Button>
      )}
      <Button size="sm" variant={mailSent ? "outline" : "primary"} disabled={!hasEmail || busy} loading={sending} onClick={email} title={hasEmail ? undefined : "No email address"}>
        {!sending && <Mail className="size-3.5" />} {mailSent ? "Again" : hasEmail ? "Email" : "No email"}
      </Button>
      <Button size="icon" variant="ghost" onClick={() => openFollowUp(lead.id)} aria-label={`Edit the message for ${lead.name}`} title="Edit the message first"><PencilLine className="size-3.5" /></Button>
    </div>
  );
}

/**
 * Send to a list: one by one, all emails at once, or a WhatsApp queue (one tap per person).
 * The list can be split between team members so each sends from their own number.
 */
export function SendPanel({ leadIds, autoEmail = false, showRows = true }: { leadIds: string[]; autoEmail?: boolean; showRows?: boolean }) {
  const { leads, settings, sender, logFollowUp, assignOwners } = useData();
  const { ready: mailReady } = useMailStatus();
  const sendAutoEmail = useAutoEmail();
  const waLinkFor = useWhatsAppLink();
  const [owner, setOwner] = useState("");
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [splitting, setSplitting] = useState(false);
  const stop = useRef(false);

  const all = useMemo(() => {
    const byId = new Map(leads.map((l) => [l.id, l]));
    return leadIds.map((id) => byId.get(id)).filter((l): l is Lead => !!l);
  }, [leads, leadIds]);
  const team = settings.senders;
  const list = owner ? all.filter((l) => l.owner === owner) : all;
  const toEmail = list.filter((l) => isValidEmail(l.email) && !lastSent(l, "email"));
  const waLeft = list.filter((l) => !lastSent(l, "whatsapp") && waLinkFor(l));
  const next = waLeft.find((l) => !skipped.has(l.id)) ?? waLeft[0];
  const waTotal = list.filter((l) => waLinkFor(l)).length;

  const emailAll = async (targets: Lead[]) => {
    if (!targets.length || progress) return;
    stop.current = false;
    setErrors({});
    setProgress({ done: 0, total: targets.length });
    const r = await sendAutoEmail(targets, (done, total) => setProgress({ done, total }), {
      stop: () => stop.current,
      onFail: (l, error) => setErrors((e) => ({ ...e, [l.id]: error })),
    });
    setProgress(null);
    const left = targets.length - r.sent.length - r.failed.length;
    if (r.failed.length) toast.error(`${r.sent.length} emailed · ${r.failed.length} failed`, { description: r.failed[0].error });
    else toast.success(`${r.sent.length} follow-up email${r.sent.length === 1 ? "" : "s"} sent`, { description: r.stopped ? `Stopped with ${left} left` : "With the brochures attached" });
  };

  // "Email everyone now" chosen before importing: start once, as soon as the leads and Zoho are ready.
  const started = useRef(false);
  useEffect(() => {
    if (!autoEmail || started.current || !mailReady || !toEmail.length) return;
    started.current = true;
    emailAll(toEmail);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoEmail, mailReady, toEmail.length]);

  const split = async () => {
    setSplitting(true);
    // Only people nobody has messaged yet change hands.
    const open = all.filter((l) => !lastSent(l, "whatsapp"));
    try {
      await assignOwners(new Map(open.map((l, i) => [l.id, team[i % team.length].name])));
      setOwner(sender?.name ?? "");
      toast.success(`Split between ${team.map((t) => t.name).join(", ")}`, { description: "Each person: log in on your own phone, open Today and pick your name." });
    } catch { /* toast shown by the data layer */ } finally { setSplitting(false); }
  };

  if (!all.length) return null;
  return (
    <div className="space-y-4 text-left">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <SenderPicker />
        <div className="flex-1" />
        {team.length > 1 && all.length > 1 && (
          <Button size="sm" variant="outline" onClick={split} loading={splitting}><UsersRound className="size-3.5" /> Split between {team.length} people</Button>
        )}
      </div>

      {team.length > 1 && all.some((l) => team.some((t) => t.name === l.owner)) && (
        <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
          {[["", "Everyone", all.length] as const, ...team.map((t) => [t.name, t.name, all.filter((l) => l.owner === t.name).length] as const)].map(([id, label, n]) => (
            <button key={id} type="button" onClick={() => setOwner(id)} className={cn("shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ring-1 ring-inset transition", owner === id ? "bg-white text-slate-900 ring-white" : "text-slate-300 ring-slate-700 hover:ring-slate-500")}>
              {label} · {n}
            </button>
          ))}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="tone-card tone-whatsapp rounded-2xl p-4">
          <div className="flex items-center gap-2 text-sm font-bold"><MessageCircle className="tone-text size-4" /> WhatsApp <span className="ml-auto text-xs font-medium text-slate-400">{waTotal - waLeft.length}/{waTotal} done</span></div>
          <p className="mt-1 min-h-8 text-xs text-slate-400">{waTotal ? "Opens each chat with the message ready. Press Send there, come back, tap for the next." : "No mobile numbers in this list."}</p>
          {next ? (
            <div className="mt-3 flex items-center gap-2">
              <a href={waLinkFor(next)} target="_blank" rel="noopener noreferrer" onClick={() => logFollowUp([next.id], "whatsapp")} className={cn(buttonClass("whatsapp", "md"), "min-w-0 flex-1")}>
                <Send className="size-4 shrink-0" /> <span className="truncate">{waLeft.length < waTotal ? "Next" : "Start"}: {next.name}</span>
              </a>
              {waLeft.length > 1 && <Button size="sm" variant="ghost" onClick={() => setSkipped((s) => new Set(s).add(next.id))}>Skip</Button>}
            </div>
          ) : waTotal > 0 && <p className="mt-3 flex items-center gap-1.5 text-sm font-semibold text-emerald-500"><Check className="size-4" /> Everyone messaged</p>}
        </div>

        <div className="tone-card tone-email rounded-2xl p-4">
          <div className="flex items-center gap-2 text-sm font-bold"><Mail className="tone-text size-4" /> Email <span className="ml-auto text-xs font-medium text-slate-400">{list.filter((l) => lastSent(l, "email")).length}/{list.filter((l) => isValidEmail(l.email)).length} done</span></div>
          <p className="mt-1 min-h-8 text-xs text-slate-400">{mailReady ? "Goes out by itself from Zoho Mail, with the brochures. Keep this page open." : "Zoho Mail isn't connected here, so emails can only be opened one by one below."}</p>
          {progress ? (
            <div className="mt-3 flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold"><Loader2 className="size-3.5 animate-spin" /> Sending {Math.min(progress.done + 1, progress.total)} of {progress.total}</div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-800"><div className="h-full rounded-full bg-brand-500 transition-all" style={{ width: `${(progress.done / progress.total) * 100}%` }} /></div>
              </div>
              <Button size="sm" variant="outline" onClick={() => { stop.current = true; }}><Square className="size-3" /> Stop</Button>
            </div>
          ) : toEmail.length ? (
            <Button className="mt-3 w-full" variant="primary" disabled={!mailReady} onClick={() => emailAll(toEmail)}><Send className="size-4" /> Email all {toEmail.length} now</Button>
          ) : (
            <p className="mt-3 flex items-center gap-1.5 text-sm font-semibold text-emerald-500">{list.some((l) => isValidEmail(l.email)) ? <><Check className="size-4" /> Everyone emailed</> : <span className="text-slate-400">No email addresses in this list</span>}</p>
          )}
        </div>
      </div>

      {showRows && (
        <ul className="max-h-[60dvh] divide-y divide-white/[0.06] overflow-y-auto rounded-2xl border border-white/[0.08]">
          {list.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
              <Avatar name={l.name} size="sm" />
              <div className="min-w-36 flex-1">
                <div className="truncate text-sm font-semibold">{l.name}</div>
                <div className="truncate text-xs text-slate-500">{[l.company, team.length > 1 && l.owner].filter(Boolean).join(" · ") || l.phone || l.email}</div>
                {errors[l.id] && <div className="text-xs text-red-500">{errors[l.id]}</div>}
              </div>
              <LeadSendButtons lead={l} busy={!!progress} />
            </li>
          ))}
          {!list.length && <li className="px-4 py-6 text-center text-sm text-slate-500">Nobody in this list for {owner}.</li>}
        </ul>
      )}
    </div>
  );
}
