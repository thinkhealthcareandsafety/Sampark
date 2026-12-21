"use client";
import { useCallback, useEffect, useState } from "react";
import { brochureBlock, mailStatus, onMailStatus, sendMail, withBrochures, type MailStatus } from "@/lib/mailer";
import { bestTemplate } from "@/lib/smart";
import type { Lead } from "@/lib/types";
import { isValidEmail, normalizePhone, renderTemplate, waLink } from "@/lib/utils";
import { useData } from "./data-provider";

/** Live Zoho Mail status (null while unknown / when the local server isn't running). */
export function useMailStatus() {
  const [status, setStatus] = useState<MailStatus | null>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let alive = true;
    mailStatus().then((s) => { if (alive) { setStatus(s); setLoaded(true); } });
    const off = onMailStatus((s) => { if (alive) { setStatus(s); setLoaded(true); } });
    return () => { alive = false; off(); };
  }, []);
  return { status, loaded, ready: !!status?.configured };
}

/** When each lead was last emailed (or began being emailed) on this page, so two sends can't overlap. */
const emailedAt = new Map<string, number>();

/**
 * Sends the default "Event follow-up" email (with all default attachments) to leads, one after
 * another. Each one is logged the moment it goes out, so every page shows it straight away and
 * nothing is lost if the page is closed halfway.
 */
export function useAutoEmail() {
  const { templates, ctx, logFollowUp } = useData();

  return useCallback(async (leads: Lead[], onProgress?: (done: number, total: number) => void, opts: { stop?: () => boolean; onFail?: (lead: Lead, error: string) => void } = {}) => {
    const tpl = templates.find((t) => t.channel === "email" && t.isDefault) ?? templates.find((t) => t.channel === "email");
    const targets = leads.filter((l) => isValidEmail(l.email));
    const result = { sent: [] as Lead[], failed: [] as { lead: Lead; error: string }[], skipped: leads.length - targets.length, stopped: false };
    if (!tpl) {
      for (const lead of targets) { result.failed.push({ lead, error: "No email template found. Add one under Templates." }); opts.onFail?.(lead, "No email template"); }
      return result;
    }
    const startedAt = Date.now();
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    if (targets.length > 1) window.addEventListener("beforeunload", warn);
    try {
      for (const [i, lead] of targets.entries()) {
        if (opts.stop?.()) { result.stopped = true; break; }
        // Already emailed (or being emailed) by another button.
        if ((emailedAt.get(lead.id) ?? 0) >= startedAt - (targets.length > 1 ? 60_000 : 0)) { onProgress?.(i + 1, targets.length); continue; }
        emailedAt.set(lead.id, Date.now());
        try {
          await sendMail({ to: lead.email!, subject: renderTemplate(tpl.subject ?? "", lead, ctx), text: renderTemplate(tpl.body, lead, ctx) });
          result.sent.push(lead);
          await logFollowUp([lead.id], "email", { auto: true });
        } catch (e) {
          emailedAt.delete(lead.id);
          const error = (e as Error).message;
          result.failed.push({ lead, error });
          opts.onFail?.(lead, error);
          // Login / setup problems will fail for everyone — stop instead of retrying each lead.
          if (/rejected the login|not set up|could not reach|limit/i.test(error)) break;
        }
        onProgress?.(i + 1, targets.length);
        if (i < targets.length - 1) await new Promise((r) => setTimeout(r, 1200)); // stay well inside Zoho's sending limits
      }
    } finally { window.removeEventListener("beforeunload", warn); }
    return result;
  }, [templates, ctx, logFollowUp]);
}

/** Ready-to-open WhatsApp chat link with the right message filled in (undefined when there's no usable number). */
export function useWhatsAppLink() {
  const { templates, ctx } = useData();
  const block = useBrochureBlock();
  return useCallback((lead: Partial<Lead>) => {
    const phone = [lead.phone, lead.altPhone].find((p) => normalizePhone(p, ctx.defaultCountryCode).length >= 11 || (!!p?.trim().startsWith("+") && normalizePhone(p).length >= 8));
    const tpl = bestTemplate(templates, "whatsapp", lead);
    if (!phone || !tpl) return undefined;
    return waLink(phone, renderTemplate(withBrochures(tpl.body, block), lead, ctx), ctx.defaultCountryCode);
  }, [templates, ctx, block]);
}

/** The WhatsApp brochure-links block from the server's attachment list ("" when none). */
export function useBrochureBlock() {
  const { status } = useMailStatus();
  return brochureBlock(status?.attachments ?? []);
}
