"use client";
import { useEffect, useState } from "react";
import { CalendarDays, MapPin } from "lucide-react";
import { eventDetails } from "@/lib/utils";
import { useData } from "./data-provider";

/** Venue + date for one event — fills "{{eventDetails}}" in the follow-up message. */
export function EventDetailsEditor({ event, compact }: { event: string; compact?: boolean }) {
  const { settings, saveSettings } = useData();
  const info = settings.eventInfo?.[event];
  const [venue, setVenue] = useState(info?.venue ?? "");
  const [date, setDate] = useState(info?.date ?? "");

  useEffect(() => { setVenue(info?.venue ?? ""); setDate(info?.date ?? ""); }, [event, info?.venue, info?.date]);

  const save = (patch: { venue?: string; date?: string }) => {
    const next = { venue: (patch.venue ?? venue).trim(), date: patch.date ?? date };
    if (next.venue === (info?.venue ?? "") && next.date === (info?.date ?? "")) return;
    saveSettings({ eventInfo: { [event]: next } });
  };

  return (
    <div className={compact ? "space-y-1.5" : "grid gap-2 sm:grid-cols-[1fr_170px]"}>
      <label className="relative block">
        <MapPin className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
        <input
          value={venue}
          onChange={(e) => setVenue(e.target.value)}
          onBlur={() => save({})}
          onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
          placeholder="Venue, e.g. Hyatt Regency, Pune"
          aria-label={`Venue of ${event}`}
          className="field py-2 pl-9 text-sm"
        />
      </label>
      <label className="relative block">
        <CalendarDays className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
        <input
          type="date"
          value={date}
          onChange={(e) => { setDate(e.target.value); save({ date: e.target.value }); }}
          aria-label={`Date of ${event}`}
          className="field py-2 pl-9 text-sm"
        />
      </label>
      {compact && (venue || date) && (
        <p className="px-1 text-[11px] text-slate-500">Message reads: “…at {event} event{eventDetails({ venue, date })}.”</p>
      )}
    </div>
  );
}
