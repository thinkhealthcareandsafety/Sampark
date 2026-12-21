"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Check, Copy, ExternalLink, FileText, Mail, MessageCircle, Paperclip, Plus, Send, Share2, Sparkles, X } from "lucide-react";
import type { Channel, Lead } from "@/lib/types";
import { bestTemplate, detectIndustry } from "@/lib/smart";
import { copyText } from "@/lib/files";
import { cn, gmailLink, isValidEmail, mailtoLink, normalizePhone, relativeTime, renderTemplate, waLink } from "@/lib/utils";
import { attachmentFiles, attachmentUrl, brochureBlock, formatSize, sendMail, withBrochures } from "@/lib/mailer";
import { useData } from "./data-provider";
import { useMailStatus } from "./use-mailer";
import { SenderPicker } from "./send-panel";
import { Avatar, Button, Modal, buttonClass } from "./ui";

/**
 * Compose → personalise → send, at zero cost: WhatsApp opens pre-filled (wa.me); email is
 * sent straight through the company's Zoho Mail (with the brochures attached) when the
 * local server is running, otherwise it opens pre-filled in Gmail / the mail app.
 */
export function FollowUpComposer({ lead, onDone, compact }: { lead: Lead; onDone?: () => void; compact?: boolean }) {
  const { templates, ctx, logFollowUp, updateLead } = useData();
  // WhatsApp number: main phone, else the alternate one on the card.
  const waPhone = [lead.phone, lead.altPhone].find((p) => normalizePhone(p, ctx.defaultCountryCode).length >= 8);
  const hasPhone = !!waPhone;
  const [newPhone, setNewPhone] = useState("");
  const savePhone = async () => {
    const v = newPhone.trim();
    if (normalizePhone(v, ctx.defaultCountryCode).length < 8) return toast.error("Enter a full mobile number");
    await updateLead(lead.id, { phone: v });
    setNewPhone("");
    toast.success("Number saved to the lead");
  };
  const hasEmail = isValidEmail(lead.email);
  const [channel, setChannel] = useState<Channel>(hasPhone || !hasEmail ? "whatsapp" : "email");
  const channelTemplates = useMemo(() => templates.filter((t) => t.channel === channel), [templates, channel]);
  const suggested = useMemo(() => bestTemplate(templates, channel, lead), [templates, channel, lead]);
  const industry = useMemo(() => detectIndustry(lead), [lead]);
  const [templateId, setTemplateId] = useState<string>("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const { status: mail, ready: mailReady } = useMailStatus();
  const block = brochureBlock(mail?.attachments ?? []);
  const [unticked, setUnticked] = useState<Set<string>>(new Set());
  const [extra, setExtra] = useState<File[]>([]);
  const [sending, setSending] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const defaults = mail?.attachments ?? [];
  const lastEmail = lead.activities.find((a) => a.type === "followup" && a.channel === "email");
  const totalSize = defaults.filter((a) => !unticked.has(a.name)).reduce((n, a) => n + a.size, 0) + extra.reduce((n, f) => n + f.size, 0);

  // Pick the smart suggestion when the channel changes.
  useEffect(() => setTemplateId(""), [channel, lead.id]);

  // Re-render the draft whenever lead / template / company details change.
  useEffect(() => {
    const tpl = channelTemplates.find((t) => t.id === templateId) ?? suggested ?? channelTemplates[0];
    if (!tpl) { setBody(""); setSubject(""); return; }
    if (tpl.id !== templateId) setTemplateId(tpl.id);
    // WhatsApp can't carry files, so brochure download links go inside the message.
    setBody(renderTemplate(tpl.channel === "whatsapp" ? withBrochures(tpl.body, block) : tpl.body, lead, ctx));
    setSubject(renderTemplate(tpl.subject ?? "", lead, ctx));
    // Not re-run on every lead change: logging the follow-up must not wipe the rep's edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lead.id, templateId, channelTemplates, suggested, ctx, block]);

  const log = async (ch: Channel, how: string) => {
    setSent(how);
    try {
      await logFollowUp([lead.id], ch);
      toast.success(`Follow-up logged · ${lead.name} is now Contacted`, { description: `Press Send in ${how} to deliver the message.` });
    } catch {
      /* toast shown by the data layer */
    }
  };

  const sendZoho = async () => {
    if (!lead.email || sending) return;
    if (totalSize > 20 * 1024 * 1024) return toast.error("Attachments are over 20 MB", { description: "Untick some files — Zoho allows about 20 MB per email." });
    setSending(true);
    try {
      const res = await sendMail({ to: lead.email, subject, text: body, attachments: defaults.filter((a) => !unticked.has(a.name)).map((a) => a.name), extra });
      setSent("Zoho Mail");
      await logFollowUp([lead.id], "email");
      toast.success(`Email sent to ${lead.name}`, { description: `From ${mail?.from} · ${res.attachments} attachment${res.attachments === 1 ? "" : "s"}` });
      // Done — close the window after a moment so the rep sees the confirmation.
      if (onDone) setTimeout(onDone, 1200);
    } catch (e) {
      toast.error("Email not sent", { description: (e as Error).message });
    } finally {
      setSending(false);
    }
  };

  const canSharePdfs = typeof navigator !== "undefined" && !!navigator.canShare && !!defaults.length &&
    (() => { try { return navigator.canShare({ files: [new File(["x"], "x.pdf", { type: "application/pdf" })] }); } catch { return false; } })();

  /** Opens the device share sheet with the brochure PDFs attached + the message (pick WhatsApp there). */
  const sharePdfs = async () => {
    try {
      await copyText(body); // WhatsApp sometimes drops the text when files are shared — it's on the clipboard to paste.
      const files = await attachmentFiles(defaults.filter((a) => !unticked.has(a.name)).map((a) => a.name));
      await navigator.share({ files, text: body, title: `Think Health Care and Safety — ${lead.name}` });
      await log("whatsapp", "the share sheet");
    } catch (e) {
      if ((e as Error).name !== "AbortError") toast.error("Couldn't open sharing", { description: (e as Error).message });
    }
  };

  const copy = async () => {
    const ok = await copyText(channel === "email" ? `${subject}\n\n${body}` : body);
    if (ok) toast.success("Message copied");
    else toast.error("Copy blocked by the browser — select the text and copy it manually");
  };

  // No number: WhatsApp opens with the message ready and you pick the contact there.
  const waHref = hasPhone ? waLink(waPhone, body, ctx.defaultCountryCode) : `https://api.whatsapp.com/send?text=${encodeURIComponent(body)}`;
  const gmailHref = hasEmail ? gmailLink(lead.email, subject, body) : undefined;
  const mailHref = hasEmail ? mailtoLink(lead.email, subject, body) : undefined;

  return (
    <div className="space-y-4">
      {/* Channel tabs */}
      <div className="grid grid-cols-2 gap-1 rounded-2xl border border-white/[0.08] bg-black/40 p-1">
        {([["whatsapp", "WhatsApp", MessageCircle, hasPhone], ["email", "Email", Mail, hasEmail]] as const).map(([id, label, Icon, ok]) => (
          <button
            key={id}
            onClick={() => { setChannel(id); setSent(null); }}
            className={cn(
              "flex items-center justify-center gap-2 rounded-xl border border-transparent py-2 text-sm font-semibold transition",
              id === "whatsapp" ? "tone-whatsapp" : "tone-email",
              channel === id ? "tone-card text-white" : "text-slate-400 hover:text-slate-200",
            )}
          >
            <Icon className="tone-text size-4" />
            {label}
            {!ok && <span className="text-[10px] font-medium text-slate-400">{id === "whatsapp" ? "(no number)" : "(no email)"}</span>}
          </button>
        ))}
      </div>

      {channel === "whatsapp" && <SenderPicker />}

      {/* Template chips — the smart pick is marked */}
      <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1">
        {channelTemplates.map((t) => (
          <button
            key={t.id}
            onClick={() => setTemplateId(t.id)}
            className={cn(
              "flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold ring-1 ring-inset transition",
              t.id === templateId ? "bg-slate-900 text-white ring-slate-900 dark:bg-white dark:text-slate-900" : "ring-slate-200 hover:ring-slate-300 dark:ring-slate-700",
            )}
          >
            {t.id === suggested?.id && <Sparkles className="size-3 text-violet-500" />}
            {t.name}
          </button>
        ))}
      </div>
      {industry && channelTemplates.find((t) => t.id === templateId)?.body.includes("{{pitch") && (
        <p className="-mt-2 text-xs text-violet-700 dark:text-violet-300">
          <Sparkles className="mr-1 inline size-3.5 align-[-2px]" />Tailored for <b>{industry.label}</b> — the pitch line is filled in automatically.
        </p>
      )}

      {channel === "email" && lastEmail && !sent && (
        <p className="-mt-1 flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200">
          <Check className="size-3.5" /> {lastEmail.text} · {relativeTime(lastEmail.at)}
        </p>
      )}
      {channel === "email" && (
        <input className="field font-semibold" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" aria-label="Email subject" />
      )}

      {/* Message preview — WhatsApp-style bubble for WA */}
      <div className={cn("rounded-2xl p-3", channel === "whatsapp" ? "bg-[#efeae2] dark:bg-[#0b141a]" : "bg-slate-50 dark:bg-ink-950/80 dark:backdrop-blur-md")}>
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={compact ? 8 : 11}
          aria-label="Message"
          className={cn(
            "w-full resize-y rounded-xl p-3 text-sm leading-relaxed outline-none",
            channel === "whatsapp" ? "bg-[#d9fdd3] text-slate-900 shadow-sm dark:bg-[#005c4b] dark:text-white" : "bg-white shadow-sm dark:bg-white/[0.1] dark:text-white dark:ring-1 dark:ring-white/10",
          )}
        />
      </div>

      {channel === "whatsapp" && !hasPhone && (
        <form onSubmit={(e) => { e.preventDefault(); savePhone(); }} className="tone-card tone-whatsapp flex flex-wrap items-center gap-2 rounded-2xl p-3">
          <span className="w-full text-xs text-slate-300">No mobile number on this lead. Add it here, or tap <b>Open in WhatsApp</b> and choose the contact yourself.</span>
          <input className="field min-w-0 flex-1" type="tel" inputMode="tel" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} placeholder="Mobile number, e.g. 98231 01908" aria-label="WhatsApp number" />
          <Button type="submit" size="sm" variant="outline" disabled={!newPhone.trim()}>Save number</Button>
        </form>
      )}

      {channel === "whatsapp" && mail && defaults.length > 0 && (
        <div className="flex items-start gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-ink-950/80 dark:backdrop-blur-md dark:text-slate-300">
          <FileText className="mt-0.5 size-3.5 shrink-0 text-red-500" />
          {block
            ? <span>Brochure download links ({defaults.filter((a) => a.link).length}) are included in the message.{canSharePdfs && <> To send the PDF files themselves, use <b>Share PDFs</b>.</>}</span>
            : <span>WhatsApp links can&apos;t carry files. Add a public link for each brochure under <b>Templates › Email attachments</b> so they go inside the message automatically{canSharePdfs ? <>, or use <b>Share PDFs</b> to attach the files</> : ""}.</span>}
        </div>
      )}

      {channel === "email" && mail && (
        <div className="tone-card tone-rose rounded-2xl p-3">
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-slate-300">
            <Paperclip className="size-3.5" /> Attachments
            <span className="font-normal">· {formatSize(totalSize)}{totalSize > 20 * 1024 * 1024 && <b className="text-red-600"> (over 20 MB)</b>}</span>
            <div className="flex-1" />
            <button onClick={() => fileRef.current?.click()} className="flex items-center gap-1 rounded-lg px-2 py-1 text-brand-600 hover:bg-brand-50 dark:hover:bg-brand-500/10">
              <Plus className="size-3.5" /> Add file
            </button>
            <input ref={fileRef} type="file" multiple hidden onChange={(e) => { const fs = [...(e.target.files ?? [])]; setExtra((x) => [...x, ...fs]); e.target.value = ""; }} />
          </div>
          <ul className="space-y-1">
            {defaults.map((a) => (
              <li key={a.name} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={!unticked.has(a.name)}
                  onChange={(e) => setUnticked((u) => { const n = new Set(u); if (e.target.checked) n.delete(a.name); else n.add(a.name); return n; })}
                  className="size-4 accent-brand-600"
                  aria-label={`Attach ${a.name}`}
                />
                <span className="min-w-0 flex-1 truncate">{a.name}</span>
                <span className="text-xs text-slate-400">{formatSize(a.size)}</span>
                <a href={attachmentUrl(a.name)} target="_blank" rel="noopener noreferrer" className="text-slate-400 hover:text-slate-700" aria-label={`Open ${a.name}`}><ExternalLink className="size-3.5" /></a>
              </li>
            ))}
            {extra.map((f, i) => (
              <li key={`${f.name}-${i}`} className="flex items-center gap-2 text-sm">
                <Paperclip className="size-4 text-brand-600" />
                <span className="min-w-0 flex-1 truncate">{f.name} <span className="text-xs text-slate-400">(this email only)</span></span>
                <span className="text-xs text-slate-400">{formatSize(f.size)}</span>
                <button onClick={() => setExtra((x) => x.filter((_, j) => j !== i))} className="text-slate-400 hover:text-red-600" aria-label={`Remove ${f.name}`}><X className="size-3.5" /></button>
              </li>
            ))}
            {!defaults.length && !extra.length && <li className="text-xs text-slate-400">No attachments. Add default brochures under Templates.</li>}
          </ul>
          {!mailReady && (
            <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">Zoho Mail isn&apos;t set up yet (add the app password to .env.local and restart), so emails open in Gmail without attachments.</p>
          )}
        </div>
      )}
      {channel === "email" && !mail && (
        <p className="text-xs text-slate-500">Tip: start the app with <code>npm start</code> to send emails automatically through Zoho Mail with your brochures attached.</p>
      )}

      {/* Actions — real links, so they open even inside sandboxed / embedded pages */}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Button variant="ghost" size="sm" onClick={copy}><Copy className="size-3.5" /> Copy</Button>
        <div className="flex-1" />
        {channel === "whatsapp" ? (
          <>
            {canSharePdfs && (
              <Button variant="outline" onClick={sharePdfs} title="Share the brochure PDFs + message — choose WhatsApp and the contact">
                <Share2 className="size-4" /> Share PDFs
              </Button>
            )}
            <a href={waHref} target="_blank" rel="noopener noreferrer" onClick={() => log("whatsapp", "WhatsApp")} className={buttonClass("whatsapp", "md")}>
              <MessageCircle className="size-4" /> {hasPhone ? "Open in WhatsApp" : "Open WhatsApp, pick contact"}
            </a>
          </>
        ) : (
          mailReady ? (
            <>
              <a href={gmailHref} target="_blank" rel="noopener noreferrer" onClick={() => log("email", "Gmail")} className={buttonClass("ghost", "sm", !hasEmail)} title="Opens Gmail without attachments">
                <Mail className="size-3.5" /> Gmail
              </a>
              <Button variant="primary" onClick={sendZoho} loading={sending} disabled={!hasEmail}>
                <Send className="size-4" /> Send via Zoho Mail
              </Button>
            </>
          ) : (
            <>
              <a href={mailHref} target="_blank" rel="noopener noreferrer" onClick={() => log("email", "your mail app")} className={buttonClass("outline", "md", !hasEmail)}>
                <Mail className="size-4" /> Mail app
              </a>
              <a href={gmailHref} target="_blank" rel="noopener noreferrer" onClick={() => log("email", "Gmail")} className={buttonClass("primary", "md", !hasEmail)}>
                <Mail className="size-4" /> Open in Gmail
              </a>
            </>
          )
        )}
      </div>

      {sent && (
        <div className="flex items-center justify-between gap-3 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800 animate-fade-in dark:bg-emerald-500/10 dark:text-emerald-200">
          <span className="flex items-center gap-2"><Check className="size-4" /> {sent === "Zoho Mail" ? "Sent via Zoho Mail" : `Opened in ${sent}`}. Logged as contacted.</span>
          {onDone && <Button size="sm" variant="ghost" onClick={onDone}>Done</Button>}
        </div>
      )}
      {!hasPhone && !hasEmail && (
        <p className="text-xs text-amber-700 dark:text-amber-400">No phone or email on this lead — add one, or copy the message.</p>
      )}
    </div>
  );
}

export function FollowUpDialog() {
  const { followUpLeadId, openFollowUp, leads } = useData();
  const lead = leads.find((l) => l.id === followUpLeadId);
  return (
    <Modal
      open={!!lead}
      onClose={() => openFollowUp(null)}
      size="lg"
      title={
        lead && (
          <span className="flex items-center gap-3">
            <Avatar name={lead.name} size="sm" />
            <span className="truncate">Follow up with {lead.name}</span>
          </span>
        )
      }
      subtitle={lead && [lead.title, lead.company].filter(Boolean).join(" · ")}
    >
      {lead && <FollowUpComposer lead={lead} onDone={() => openFollowUp(null)} />}
    </Modal>
  );
}
