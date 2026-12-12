"use client";
import { useCallback, useEffect, useState } from "react";
import { brochureBlock, mailStatus, onMailStatus, sendMail, type MailStatus } from "@/lib/mailer";
import type { Lead } from "@/lib/types";
import { isValidEmail, renderTemplate } from "@/lib/utils";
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

/**
 * Sends the default "Event follow-up" email (with all default attachments) to leads,
 * one after another, and logs each one on the lead's timeline.
 */
export function useAutoEmail() {
  const { templates, ctx, logFollowUp } = useData();

  return useCallback(async (leads: Lead[], onProgress?: (done: number, total: number) => void) => {
    const tpl = templates.find((t) => t.channel === "email" && t.isDefault) ?? templates.find((t) => t.channel === "email");
    const targets = leads.filter((l) => isValidEmail(l.email));
    const result = { sent: [] as Lead[], failed: [] as { lead: Lead; error: string }[], skipped: leads.length - targets.length };
    if (!tpl) return result;
    for (const [i, lead] of targets.entries()) {
      try {
        await sendMail({ to: lead.email!, subject: renderTemplate(tpl.subject ?? "", lead, ctx), text: renderTemplate(tpl.body, lead, ctx) });
        result.sent.push(lead);
      } catch (e) {
        result.failed.push({ lead, error: (e as Error).message });
        // Login / setup problems will fail for everyone — stop instead of retrying each lead.
        if (/rejected the login|not set up|could not reach|limit/i.test((e as Error).message)) break;
      }
      onProgress?.(i + 1, targets.length);
      if (i < targets.length - 1) await new Promise((r) => setTimeout(r, 1200)); // stay well inside Zoho's sending limits
    }
    if (result.sent.length) await logFollowUp(result.sent.map((l) => l.id), "email", { auto: true });
    return result;
  }, [templates, ctx, logFollowUp]);
}

/** The WhatsApp brochure-links block from the server's attachment list ("" when none). */
export function useBrochureBlock() {
  const { status } = useMailStatus();
  return brochureBlock(status?.attachments ?? []);
}
