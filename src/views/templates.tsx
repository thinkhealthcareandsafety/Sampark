"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Mail, MessageCircle, Plus, Save, Star, Trash2 } from "lucide-react";
import { useData } from "@/components/data-provider";
import { useDialog } from "@/components/dialogs";
import { AttachmentsPanel } from "@/components/attachments-panel";
import { Badge, Button, Field, PageHeader } from "@/components/ui";
import type { Channel, Lead, Template, TemplatePurpose } from "@/lib/types";
import { cn, renderTemplate, TEMPLATE_VARS } from "@/lib/utils";

const SAMPLE_LEAD: Partial<Lead> = {
  name: "Anupkumar Patil", company: "Apollo Clinic", title: "Admin Head", city: "Pune",
  interests: ["AED Devices", "CPR Training"],
};

export default function TemplatesPage() {
  const { ready, templates, settings, ctx, leads, saveTemplate, deleteTemplate } = useData();
  const dialog = useDialog();
  const [channel, setChannel] = useState<Channel>("whatsapp");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Partial<Template>>({});
  const [saving, setSaving] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const list = templates.filter((t) => t.channel === channel);
  const previewLead = useMemo(() => ({ ...SAMPLE_LEAD, event: settings.currentEvent || settings.events[0] || "Security 360", ...(leads[0] ?? {}) }), [leads, settings.currentEvent]);

  useEffect(() => {
    if (!ready || selectedId === "new") return;
    const t = list.find((x) => x.id === selectedId) ?? list[0];
    if (t) { setSelectedId(t.id); setDraft(t); } else { setSelectedId("new"); setDraft({ channel, name: "", body: "", subject: "" }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, channel, templates, selectedId]);

  const dirty = useMemo(() => {
    const t = templates.find((x) => x.id === draft.id);
    return !t || t.name !== draft.name || t.body !== draft.body || (t.subject ?? "") !== (draft.subject ?? "") || (t.purpose ?? "general") !== (draft.purpose ?? "general");
  }, [templates, draft]);

  const insertVar = (key: string) => {
    const el = bodyRef.current;
    const token = `{{${key}}}`;
    const body = draft.body ?? "";
    if (!el) return setDraft({ ...draft, body: body + token });
    const start = el.selectionStart, end = el.selectionEnd;
    setDraft({ ...draft, body: body.slice(0, start) + token + body.slice(end) });
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(start + token.length, start + token.length); });
  };

  const save = async (makeDefault = false) => {
    setSaving(true);
    try {
      const saved = await saveTemplate({ ...draft, channel, isDefault: makeDefault || draft.isDefault });
      setSelectedId(saved.id);
      setDraft(saved);
      toast.success(makeDefault ? "Saved & set as default" : "Template saved");
    } catch {
      /* error toast shown by the data layer */
    } finally {
      setSaving(false);
    }
  };

  const preview = renderTemplate(draft.body ?? "", previewLead, ctx);
  const previewSubject = renderTemplate(draft.subject ?? "", previewLead, ctx);

  return (
    <div>
      <PageHeader title="Message templates" subtitle="Pre-drafted follow-ups. Placeholders like {{firstName}} are filled in for every lead." />

      <div className="mb-5 inline-grid grid-cols-2 gap-1 rounded-2xl border border-white/[0.08] bg-black/40 p-1 backdrop-blur">
        {([["whatsapp", "WhatsApp", MessageCircle], ["email", "Email", Mail]] as const).map(([id, label, Icon]) => (
          <button key={id} onClick={() => { setChannel(id); setSelectedId(null); }} className={cn("flex items-center gap-2 rounded-xl border border-transparent px-5 py-2 text-sm font-semibold transition", id === "whatsapp" ? "tone-whatsapp" : "tone-email", channel === id ? "tone-card text-white" : "tone-text")}>
            <Icon className="size-4" /> {label}
          </button>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-[260px_1fr_380px]">
        {/* List */}
        <div className="space-y-2 animate-slide-up">
          {list.map((t) => (
            <button key={t.id} onClick={() => setSelectedId(t.id)} className={cn("tone-card w-full rounded-[18px] p-3.5 text-left transition", t.channel === "whatsapp" ? "tone-whatsapp" : "tone-email", selectedId === t.id && "ring-2 ring-white/40")}>
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-bold">{t.name}</span>
                {t.isDefault && <Badge className="bg-brand-50 text-brand-700 dark:bg-brand-500/10 dark:text-brand-300"><Star className="size-3 fill-current" /> Default</Badge>}
              </div>
              <p className="mt-1 line-clamp-2 text-xs text-slate-500">{t.body}</p>
            </button>
          ))}
          <Button variant="outline" className="w-full border-dashed" onClick={() => { setSelectedId("new"); setDraft({ channel, name: "", body: "", subject: "" }); }}>
            <Plus className="size-4" /> New template
          </Button>
        </div>

        {/* Editor */}
        <div className={cn("tone-panel space-y-4 rounded-[18px] p-5 animate-slide-up", channel === "whatsapp" ? "tone-whatsapp" : "tone-email")}>
          <div className="grid gap-4 sm:grid-cols-[1fr_200px]">
            <Field label="Template name"><input className="field" value={draft.name ?? ""} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="e.g. Post-workshop thank you" /></Field>
            <Field label="Smart-suggest for">
              <select className="field" value={draft.purpose ?? "general"} onChange={(e) => setDraft({ ...draft, purpose: e.target.value as TemplatePurpose })}>
                <option value="general">Any lead</option>
                <option value="training">Training interest</option>
                <option value="products">Equipment interest</option>
              </select>
            </Field>
          </div>
          {channel === "email" && (
            <Field label="Subject"><input className="field" value={draft.subject ?? ""} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} /></Field>
          )}
          <div>
            <span className="label">Message</span>
            <textarea ref={bodyRef} value={draft.body ?? ""} onChange={(e) => setDraft({ ...draft, body: e.target.value })} rows={14} className="field font-mono text-[13px] leading-relaxed" />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {TEMPLATE_VARS.map((v) => (
                <button key={v.key} onClick={() => insertVar(v.key)} className="rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-600 transition hover:bg-brand-50 hover:text-brand-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-brand-500/10">
                  + {v.label}
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-slate-500">Tip: <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">{"{{company|your team}}"}</code> uses “your team” when the company is unknown. <b>Smart pitch</b> writes a line tailored to the lead’s industry (hospital, school, factory…).{channel === "whatsapp" && <> Use <b>*bold*</b> and <i>_italic_</i> like in WhatsApp.</>}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
            {draft.id && list.length > 1 && (
              <Button variant="danger" size="sm" onClick={async () => {
                if (await dialog.confirm({ title: `Delete “${draft.name}”?`, text: "The whole team loses this template.", confirmLabel: "Delete", danger: true })) {
                  await deleteTemplate(draft.id!); setSelectedId(null); toast.success("Deleted");
                }
              }}>
                <Trash2 className="size-3.5" /> Delete
              </Button>
            )}
            <div className="flex-1" />
            {!draft.isDefault && <Button variant="outline" onClick={() => save(true)} loading={saving}><Star className="size-4" /> Save as default</Button>}
            <Button variant="primary" onClick={() => save()} disabled={!dirty} loading={saving}><Save className="size-4" /> Save</Button>
          </div>
        </div>

        {/* Preview */}
        <div className="animate-slide-up lg:sticky lg:top-24 lg:self-start">
          <div className="label">Live preview · {previewLead.name}</div>
          {channel === "whatsapp" ? (
            <div className="overflow-hidden rounded-[28px] border-[6px] border-slate-900 bg-[#efeae2] shadow-[var(--shadow-lift)] dark:border-slate-700 dark:bg-[#0b141a]">
              <div className="flex items-center gap-2.5 bg-[#075e54] px-4 py-3 text-white">
                <div className="grid size-8 place-items-center rounded-full bg-white/20 text-xs font-bold">{settings.companyName[0]}</div>
                <div className="text-sm font-semibold">{settings.companyName}</div>
              </div>
              <div className="min-h-72 p-4">
                <div className="ml-auto max-w-[90%] rounded-xl rounded-tr-sm bg-[#d9fdd3] px-3 py-2 text-[13px] leading-relaxed whitespace-pre-wrap text-slate-900 shadow-sm dark:bg-[#005c4b] dark:text-white">
                  <WhatsAppText text={preview} />
                  <div suppressHydrationWarning className="mt-1 text-right text-[10px] text-slate-500 dark:text-white/60">{new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} ✓✓</div>
                </div>
              </div>
            </div>
          ) : (
            <div className="surface overflow-hidden">
              <div className="border-b border-slate-100 bg-slate-50 px-4 py-3 text-xs dark:border-slate-800 dark:bg-ink-950/80 dark:backdrop-blur-md">
                <div><span className="text-slate-400">To:</span> {previewLead.name}</div>
                <div className="mt-1 font-semibold">{previewSubject || <span className="text-slate-400">No subject</span>}</div>
              </div>
              <div className="min-h-72 p-4 text-[13px] leading-relaxed whitespace-pre-wrap">{preview}</div>
            </div>
          )}
        </div>
      </div>
      <AttachmentsPanel />
    </div>
  );
}

/** Render WhatsApp *bold* and _italic_ markers. */
function WhatsAppText({ text }: { text: string }) {
  const parts = text.split(/(\*[^*\n]+\*|_[^_\n]+_)/g);
  return (
    <>
      {parts.map((p, i) =>
        /^\*[^*]+\*$/.test(p) ? <b key={i}>{p.slice(1, -1)}</b> : /^_[^_]+_$/.test(p) ? <i key={i}>{p.slice(1, -1)}</i> : <span key={i}>{p}</span>,
      )}
    </>
  );
}
