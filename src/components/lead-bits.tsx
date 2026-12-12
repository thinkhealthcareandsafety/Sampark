"use client";
import { BellRing, CalendarClock, RotateCcw } from "lucide-react";
import { dayFromToday, reminderDate } from "@/lib/logic";
import { TEMPERATURES, WIN_BACK_GAPS, type Lead, type Temperature } from "@/lib/types";
import { cn } from "@/lib/utils";

const TEMP_STYLE: Record<Temperature, string> = {
  hot: "bg-red-50 text-red-700 ring-red-600/20 dark:bg-red-500/10 dark:text-red-300 dark:ring-red-400/20",
  warm: "bg-amber-50 text-amber-800 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-400/20",
  cold: "bg-sky-50 text-sky-700 ring-sky-600/20 dark:bg-sky-500/10 dark:text-sky-300 dark:ring-sky-400/20",
};

/** One-tap Hot / Warm / Cold. */
export function TemperaturePicker({ value, onChange, size = "md" }: { value?: Temperature; onChange: (t: Temperature) => void; size?: "sm" | "md" }) {
  return (
    <div className="inline-flex gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800/60" role="radiogroup" aria-label="How interested?">
      {TEMPERATURES.map((t) => {
        const on = (value ?? "warm") === t.id;
        return (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={on}
            title={t.hint}
            onClick={() => onChange(t.id)}
            className={cn(
              "rounded-lg font-semibold transition",
              size === "sm" ? "px-2 py-1 text-[11px]" : "px-3 py-1.5 text-xs",
              on ? "bg-white shadow-sm dark:bg-white/[0.1] dark:text-white dark:ring-1 dark:ring-white/10" : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200",
            )}
          >
            {t.emoji} {t.label}
          </button>
        );
      })}
    </div>
  );
}

export function TemperatureChip({ value, className }: { value?: Temperature; className?: string }) {
  if (!value) return null;
  const t = TEMPERATURES.find((x) => x.id === value)!;
  return <span className={cn("inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold ring-1 ring-inset", TEMP_STYLE[value], className)}>{t.emoji} {t.label}</span>;
}

/** "Remind today" / "Overdue 3d" / "Remind in 2d" for contacted leads. */
export function ReminderChip({ lead, className }: { lead: Lead; className?: string }) {
  const due = reminderDate(lead);
  if (!due) return null;
  const today = dayFromToday();
  const days = Math.round((new Date(`${due}T00:00:00`).getTime() - new Date(`${today}T00:00:00`).getTime()) / 86400000);
  const overdue = days < 0, isToday = days === 0;
  const Icon = overdue || isToday ? BellRing : CalendarClock;
  return (
    <span
      title={`Next follow-up: ${new Date(`${due}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`}
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-bold",
        overdue ? "bg-red-600 text-white" : isToday ? "bg-amber-500 text-white" : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400",
        className,
      )}
    >
      <Icon className="size-3" />
      {overdue ? `Overdue ${-days}d` : isToday ? "Follow up today" : `Follow up in ${days}d`}
    </span>
  );
}

/** Status of a lost lead's win-back plan: "Win-back 1/3 · in 23d", "Win-back due", "Win-back done". */
export function WinBackChip({ lead, className }: { lead: Lead; className?: string }) {
  if (lead.stage !== "lost" || lead.winBackStep === undefined) return null;
  const total = WIN_BACK_GAPS.length;
  if (lead.winBackStep >= total || !lead.nextFollowUpAt) {
    return <span className={cn("inline-flex items-center gap-1 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-500 dark:bg-slate-800 dark:text-slate-400", className)}><RotateCcw className="size-3" />Win-back done</span>;
  }
  const days = Math.round((new Date(`${lead.nextFollowUpAt}T00:00:00`).getTime() - new Date(`${dayFromToday()}T00:00:00`).getTime()) / 86400000);
  const due = days <= 0;
  return (
    <span
      title={`Win-back follow-up ${lead.winBackStep + 1} of ${total} on ${new Date(`${lead.nextFollowUpAt}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`}
      className={cn("inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-bold", due ? "bg-violet-600 text-white" : "bg-violet-50 text-violet-700 dark:bg-violet-500/10 dark:text-violet-300", className)}
    >
      <RotateCcw className="size-3" />
      Win-back {lead.winBackStep + 1}/{total} · {due ? "due now" : days > 45 ? `in ${Math.round(days / 30)} mo` : `in ${days}d`}
    </span>
  );
}
