"use client";
import { useEffect, useState } from "react";
import { CheckCircle2, Circle, Rocket, X } from "lucide-react";
import { NavLink, type View } from "./router";
import { useData } from "./data-provider";
import { useMailStatus } from "./use-mailer";
import { cn } from "@/lib/utils";

const KEY = "sampark-setup-dismissed";

/** First-run guide: the four things that make the event-to-order flow work. */
export function SetupChecklist() {
  const { profile, settings, leads } = useData();
  const { status, loaded } = useMailStatus();
  const [hidden, setHidden] = useState(true);
  useEffect(() => setHidden(localStorage.getItem(KEY) === "1"), []);

  const ev = settings.currentEvent;
  const steps: { done: boolean; title: string; text: string; to: View }[] = [
    { done: !!profile.senderName, title: "Add your name & phone", text: "Your signature on every follow-up.", to: "preferences" },
    ...(status ? [{ done: status.configured, title: "Connect Zoho Mail", text: "So emails with brochures go out automatically.", to: "templates" as View }] : []),
    { done: !!ev && !!settings.eventInfo?.[ev]?.venue, title: "Set the event you're at", text: "Top bar › pick the event, add venue & date.", to: "preferences" },
    { done: leads.length > 0, title: "Capture your first card", text: "Snap a card — the follow-up goes out in seconds.", to: "scan" },
  ];
  const left = steps.filter((s) => !s.done).length;
  if (!loaded || hidden || !left) return null;

  return (
    <div className="tone-panel tone-brand relative overflow-hidden rounded-[18px] p-5 animate-slide-up">
      <button onClick={() => { localStorage.setItem(KEY, "1"); setHidden(true); }} className="absolute top-3 right-3 grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Hide setup guide"><X className="size-4" /></button>
      <div className="flex items-center gap-2 font-bold"><Rocket className="tone-text size-4" /> Get set up — {steps.length - left} of {steps.length} done</div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
        <div className="h-full rounded-full bg-brand-600 transition-all duration-700" style={{ width: `${((steps.length - left) / steps.length) * 100}%` }} />
      </div>
      <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {steps.map((s) => (
          <NavLink key={s.title} to={s.to} className={cn("tone-card flex gap-3 rounded-xl p-3 transition", s.done ? "tone-emerald" : "tone-amber")}>
            {s.done ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600" /> : <Circle className="tone-text mt-0.5 size-5 shrink-0" />}
            <div>
              <div className={cn("text-sm font-semibold", s.done && "text-slate-500 line-through")}>{s.title}</div>
              <div className="text-xs text-slate-500">{s.text}</div>
            </div>
          </NavLink>
        ))}
      </div>
    </div>
  );
}
