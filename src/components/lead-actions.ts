"use client";
import { useCallback } from "react";
import { toast } from "sonner";
import { dayFromToday, monthsFromToday } from "@/lib/logic";
import { WIN_BACK_GAPS, type Lead } from "@/lib/types";

const fmt = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
import { formatINR } from "@/lib/utils";
import { useData } from "./data-provider";
import { useDialog } from "./dialogs";

/** Closing a lead always captures the "why" (lost) or the "how much" (converted) for reporting. */
export function useLeadActions() {
  const { updateLead, markLost: markLostLead, winBack } = useData();
  const dialog = useDialog();

  const markConverted = useCallback(async (lead: Lead) => {
    const v = await dialog.prompt({
      title: `🎉 ${lead.name} converted!`,
      text: "Order value in ₹ (optional) — it shows up in your event results.",
      input: { placeholder: "e.g. 45000", initial: lead.value ? String(lead.value) : "" },
    });
    if (v === null) return false;
    const value = Number(String(v).replace(/[^\d.]/g, ""));
    await updateLead(lead.id, { stage: "converted", ...(value > 0 ? { value } : {}), note: value > 0 ? `Converted · order ${formatINR(value)}` : "Converted" });
    toast.success(`🎉 ${lead.name} converted!`);
    return true;
  }, [dialog, updateLead]);

  const markLost = useCallback(async (lead: Lead) => {
    const r = await dialog.promptWithCheck({
      title: `Mark ${lead.name} as lost?`,
      text: "Add a short reason for the team (optional).",
      confirmLabel: "Mark as lost",
      input: { placeholder: "e.g. Budget not approved", suggestions: ["Budget not approved", "Bought from another vendor", "Not interested right now", "No response after follow-ups"] },
      check: {
        label: "Win-back: follow up again later",
        hint: `After 1 month (${fmt(monthsFromToday(1))}), then 2 months later, then a final one 3 months after that. Reminders appear in Today.`,
        initial: true,
      },
    });
    if (!r) return false;
    await markLostLead(lead.id, r.text.trim(), r.checked);
    toast(`${lead.name} moved to Lost`, { description: r.checked ? `Win-back follow-up on ${fmt(monthsFromToday(1))}` : undefined });
    return true;
  }, [dialog, markLostLead]);

  /** Win-back round done: they're interested again → back to Contacted; otherwise the next round is scheduled. */
  const winBackOutcome = useCallback(async (lead: Lead, outcome: "reopen" | "later" | "stop", note?: string) => {
    if (outcome === "reopen") {
      await updateLead(lead.id, { stage: "contacted", note: `Win-back worked: ${note?.trim() || "interested again"}` });
      toast.success(`${lead.name} is back in Contacted 🎉`);
    } else if (outcome === "stop") {
      await winBack(lead.id, "stop");
      toast(`Win-back stopped for ${lead.name}`);
    } else {
      await winBack(lead.id, "advance", note?.trim() || "no interest yet");
      const step = (lead.winBackStep ?? 0) + 1;
      toast(step >= WIN_BACK_GAPS.length ? `Final win-back done for ${lead.name}` : `Next win-back in ${WIN_BACK_GAPS[step]} months`, { description: lead.name });
    }
  }, [updateLead, winBack]);

  /** Record what happened and when to follow up next. */
  const scheduleNext = useCallback(async (lead: Lead, days: number, note?: string) => {
    const when = dayFromToday(days);
    await updateLead(lead.id, { nextFollowUpAt: when, ...(note?.trim() ? { note: note.trim() } : {}) });
    toast.success(`Next follow-up ${days === 1 ? "tomorrow" : `in ${days} days`}`, { description: lead.name });
  }, [updateLead]);

  /** Same, for a specific date (YYYY-MM-DD) picked by the rep. */
  const scheduleOn = useCallback(async (lead: Lead, date: string, note?: string) => {
    await updateLead(lead.id, { nextFollowUpAt: date, ...(note?.trim() ? { note: note.trim() } : {}) });
    toast.success(`Next follow-up on ${new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}`, { description: lead.name });
  }, [updateLead]);

  return { markConverted, markLost, scheduleNext, scheduleOn, winBackOutcome };
}
