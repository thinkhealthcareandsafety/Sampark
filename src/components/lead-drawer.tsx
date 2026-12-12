"use client";
import { useBrochureBlock } from "@/components/use-mailer";
import { withBrochures } from "@/lib/mailer";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Building2, CalendarDays, Check, Globe, Mail, MapPin, MessageCircle, MessageSquarePlus, Pencil, Phone, Send,
  Sparkles, StickyNote, Trash2, X,
} from "lucide-react";
import { STAGES, type Activity, type LeadInput } from "@/lib/types";
import { bestTemplate, detectIndustry, pitchFor } from "@/lib/smart";
import { cn, formatINR, gmailLink, relativeTime, renderTemplate, waLink } from "@/lib/utils";
import { useData } from "./data-provider";
import { useDialog } from "./dialogs";
import { LeadForm } from "./lead-form";
import { TemperaturePicker, WinBackChip } from "./lead-bits";
import { useLeadActions } from "./lead-actions";
import { dayFromToday, reminderDate } from "@/lib/logic";
import { Avatar, Badge, Button, Drawer, STAGE_STYLE, StageBadge } from "./ui";

const ACTIVITY_ICON: Record<Activity["type"], typeof Send> = { created: Sparkles, followup: Send, stage: Check, note: StickyNote };

export function LeadDrawer() {
  const { openLeadId, openLead, leads, updateLead, moveStage, deleteLeads, openFollowUp, logFollowUp, templates, ctx, getCardImage, winBack } = useData();
  const dialog = useDialog();
  const { markConverted, markLost } = useLeadActions();
  const brochures = useBrochureBlock();
  const lead = leads.find((l) => l.id === openLeadId);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<LeadInput>({});
  const [note, setNote] = useState("");
  const [showCard, setShowCard] = useState(false);
  const [cardSrc, setCardSrc] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    setEditing(false);
    setNote("");
    setShowCard(false);
    setCardSrc(undefined);
  }, [openLeadId]);

  const toggleCard = async () => {
    if (!showCard && cardSrc === undefined && lead) setCardSrc(await getCardImage(lead.id));
    setShowCard((s) => !s);
  };

  if (!lead) return <Drawer open={false} onClose={() => openLead(null)}>{null}</Drawer>;

  const startEdit = () => {
    setDraft({ ...lead });
    setEditing(true);
  };
  const save = async () => {
    const { name, title, company, email, phone, altPhone, website, address, city, notes, event, interests, value } = draft;
    await updateLead(lead.id, { name, title, company, email, phone, altPhone, website, address, city, notes, event, interests, value: value ?? undefined });
    setEditing(false);
    toast.success("Saved");
  };
  const addNote = async () => {
    if (!note.trim()) return;
    await updateLead(lead.id, { note });
    setNote("");
  };
  const remove = async () => {
    const ok = await dialog.confirm({ title: `Delete ${lead.name}?`, text: "The lead, its history and card photo will be removed for everyone. This cannot be undone.", confirmLabel: "Delete", danger: true });
    if (!ok) return;
    openLead(null);
    await deleteLeads([lead.id]);
    toast.success("Lead deleted");
  };

  const waTpl = bestTemplate(templates, "whatsapp", lead);
  const emailTpl = bestTemplate(templates, "email", lead);
  const industry = detectIndustry(lead);

  return (
    <Drawer open onClose={() => openLead(null)}>
      {/* Header */}
      <div className={cn("relative border-b border-white/[0.08] px-6 pt-6 pb-5", STAGE_STYLE[lead.stage].tone)}>
        <div className="absolute inset-0 bg-[linear-gradient(180deg,color-mix(in_oklab,var(--tone)_22%,transparent),transparent)] shadow-[inset_0_3px_0_var(--tone)]" />
        <div className="relative flex items-start gap-4">
          <Avatar name={lead.name} size="lg" />
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-xl font-extrabold">{lead.name}</h2>
            <p className="truncate text-sm text-slate-500 dark:text-slate-400">{[lead.title, lead.company].filter(Boolean).join(" · ") || "—"}</p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <StageBadge stage={lead.stage} />
              {lead.event && <Badge><CalendarDays className="size-3" />{lead.event}</Badge>}
              <Badge>{{ card: "Business card", import: "Imported", manual: "Manual" }[lead.source]}</Badge>
            </div>
          </div>
          <Button variant="ghost" size="icon" onClick={() => openLead(null)} aria-label="Close"><X className="size-5" /></Button>
        </div>

        {/* Stage switcher */}
        <div className="relative mt-5 grid grid-cols-4 gap-1 rounded-2xl border border-white/[0.08] bg-black/40 p-1">
          {STAGES.map((s) => {
            const st = STAGE_STYLE[s.id];
            const Icon = st.icon;
            const active = lead.stage === s.id;
            return (
              <button
                key={s.id}
                onClick={() => { if (active) return; if (s.id === "converted") markConverted(lead); else if (s.id === "lost") markLost(lead); else moveStage([lead.id], s.id); }}
                className={cn(
                  "flex items-center justify-center gap-1.5 rounded-xl border border-transparent py-2 text-xs font-bold transition",
                  st.tone,
                  active ? "tone-card text-white" : "text-slate-400 hover:text-slate-200",
                )}
              >
                <Icon className="tone-text size-3.5" />
                {s.label}
              </button>
            );
          })}
        </div>

        {/* Priority + next reminder */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <TemperaturePicker size="sm" value={lead.temperature} onChange={(temperature) => updateLead(lead.id, { temperature })} />
          {lead.stage === "lost" && (
            <div className="flex items-center gap-2">
              <WinBackChip lead={lead} />
              {lead.winBackStep === undefined || lead.winBackStep >= 3 ? (
                <Button size="sm" variant="outline" onClick={() => { winBack(lead.id, "start"); toast.success("Win-back plan started", { description: "Follow-ups after 1, then 2, then 3 months" }); }}>
                  {lead.winBackStep === undefined ? "Start win-back" : "Restart win-back"}
                </Button>
              ) : (
                <Button size="sm" variant="ghost" onClick={() => { winBack(lead.id, "stop"); toast("Win-back stopped"); }}>Stop</Button>
              )}
            </div>
          )}
          {lead.stage === "contacted" && (
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-500">
              Next follow-up
              <input
                type="date"
                min={dayFromToday()}
                value={reminderDate(lead) ?? ""}
                onChange={(e) => e.target.value && updateLead(lead.id, { nextFollowUpAt: e.target.value })}
                className="field w-auto py-1.5 text-xs"
                aria-label="Next follow-up date"
              />
            </label>
          )}
        </div>

        {/* Quick actions */}
        <div className="relative mt-3 grid grid-cols-4 gap-2">
          <Button variant="primary" className="col-span-2" onClick={() => openFollowUp(lead.id)}><Send className="size-4" /> Follow up</Button>
          <a
            href={lead.phone ? waLink(lead.phone, renderTemplate(withBrochures(waTpl?.body ?? "", brochures), lead, ctx), ctx.defaultCountryCode) : undefined}
            target="_blank" rel="noopener"
            onClick={() => logFollowUp([lead.id], "whatsapp")}
            className={cn("grid place-items-center rounded-xl bg-[#25D366]/10 text-[#128C7E] transition hover:bg-[#25D366]/20 dark:text-[#25D366]", !lead.phone && "pointer-events-none opacity-40")}
            title="Quick WhatsApp"
          >
            <MessageCircle className="size-5" />
          </a>
          <a
            href={lead.phone ? `tel:${lead.phone}` : undefined}
            className={cn("grid place-items-center rounded-xl bg-sky-500/10 text-sky-600 transition hover:bg-sky-500/20 dark:text-sky-400", !lead.phone && "pointer-events-none opacity-40")}
            title="Call"
          >
            <Phone className="size-5" />
          </a>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-6 py-5">
        {editing ? (
          <div className="animate-fade-in">
            <LeadForm value={draft} onChange={setDraft} />
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
              <Button variant="primary" onClick={save}>Save changes</Button>
            </div>
          </div>
        ) : (
          <>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-bold">Contact details</h3>
              <Button variant="ghost" size="sm" onClick={startEdit}><Pencil className="size-3.5" /> Edit</Button>
            </div>
            <dl className="tone-card tone-sky divide-y divide-white/[0.06] rounded-2xl">
              {[
                [Phone, lead.phone, lead.phone && `tel:${lead.phone}`],
                [Phone, lead.altPhone, lead.altPhone && `tel:${lead.altPhone}`],
                [Mail, lead.email, lead.email && gmailLink(lead.email, renderTemplate(emailTpl?.subject ?? "", lead, ctx), "")],
                [Building2, lead.company, undefined],
                [Globe, lead.website, lead.website && ((w) => (w.startsWith("http") ? w : `https://${w}`))(lead.website.split(/[,\s]+/)[0])],
                [MapPin, [lead.address, lead.city].filter(Boolean).join(lead.address?.includes(lead.city ?? "\u0000") ? "" : ", "), undefined],
              ]
                .filter(([, v]) => v)
                .map(([Icon, v, href], i) => {
                  const I = Icon as typeof Phone;
                  return (
                    <div key={i} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                      <I className="size-4 shrink-0 text-slate-400" />
                      {href ? (
                        <a href={href as string} target="_blank" rel="noopener" className="truncate font-medium hover:text-brand-600">{v as string}</a>
                      ) : (
                        <span className="truncate">{v as string}</span>
                      )}
                    </div>
                  );
                })}
            </dl>

            <div className="tone-card tone-winback mt-4 rounded-2xl p-4">
              <div className="flex items-center gap-1.5 text-xs font-bold text-violet-700 dark:text-violet-300">
                <Sparkles className="size-3.5" /> Smart pitch{industry ? ` · ${industry.label}` : ""}
              </div>
              <p className="mt-1.5 text-sm text-slate-700 dark:text-slate-300">{pitchFor(lead)}</p>
            </div>

            {(lead.interests.length > 0 || lead.value) && (
              <div className="mt-4 flex flex-wrap items-center gap-1.5">
                {lead.interests.map((i) => <Badge key={i} className="bg-brand-50 text-brand-700 dark:bg-brand-500/10 dark:text-brand-300">{i}</Badge>)}
                {!!lead.value && <Badge className="bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">{formatINR(lead.value)}</Badge>}
              </div>
            )}

            {lead.notes && (
              <div className="mt-4 rounded-2xl bg-amber-50/70 p-4 text-sm whitespace-pre-wrap text-amber-950 dark:bg-amber-500/5 dark:text-amber-100">{lead.notes}</div>
            )}

            {lead.hasCardImage && (
              <div className="mt-4">
                <button onClick={toggleCard} className="text-xs font-semibold text-brand-600 hover:underline">
                  {showCard ? "Hide" : "View"} business card photo
                </button>
                {showCard && (cardSrc
                  ? <img src={cardSrc} alt="Business card" className="mt-2 w-full rounded-2xl border border-slate-200 animate-fade-in dark:border-slate-800" />
                  : <p className="mt-2 text-xs text-slate-400">Photo not available on this device.</p>)}
              </div>
            )}
          </>
        )}

        {/* Activity */}
        <h3 className="mt-7 mb-3 text-sm font-bold">Activity</h3>
        <div className="mb-4 flex gap-2">
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && addNote()}
            placeholder="Add a note (e.g. Called, wants quote for 3 AEDs)"
            className="field"
          />
          <Button variant="outline" size="icon" className="h-[42px] w-[42px]" onClick={addNote} aria-label="Add note"><MessageSquarePlus className="size-4" /></Button>
        </div>
        <ol className="relative space-y-2.5 border-l border-white/10 pl-6">
          {lead.activities.map((a) => {
            const Icon = ACTIVITY_ICON[a.type];
            return (
              <li key={a.id} className={cn("tone-card relative rounded-xl px-3 py-2", { created: "tone-blue", followup: /whatsapp/i.test(a.text) ? "tone-whatsapp" : "tone-email", stage: "tone-violet", note: "tone-amber" }[a.type])}>
                <span className="tone-bar absolute top-2.5 -left-[35px] grid size-6 place-items-center rounded-full text-black/80 ring-4 ring-ink-900">
                  <Icon className="size-3" />
                </span>
                <p className="text-sm font-medium">
                  {a.text}
                  {a.auto && <span className="ml-1.5 rounded bg-violet-100 px-1 py-0.5 text-[10px] font-bold text-violet-700 dark:bg-violet-500/15 dark:text-violet-300">AUTO</span>}
                </p>
                <p className="text-xs text-slate-400">{relativeTime(a.at)} · {new Date(a.at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</p>
              </li>
            );
          })}
        </ol>
      </div>

      <div className="flex items-center justify-between border-t border-slate-100 px-6 py-3 text-xs text-slate-400 dark:border-slate-800">
        <span>Added {relativeTime(lead.createdAt)} · {lead.followUpCount} follow-up{lead.followUpCount === 1 ? "" : "s"}</span>
        <Button variant="danger" size="sm" onClick={remove}><Trash2 className="size-3.5" /> Delete</Button>
      </div>
    </Drawer>
  );
}
