"use client";
import { INTERESTS, type LeadInput } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Field } from "./ui";
import { useData } from "./data-provider";
import { TemperaturePicker } from "./lead-bits";

export function InterestPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {INTERESTS.map((i) => {
        const on = value.includes(i);
        return (
          <button
            key={i}
            type="button"
            onClick={() => onChange(on ? value.filter((x) => x !== i) : [...value, i])}
            className={cn(
              "rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset transition",
              on
                ? "bg-brand-600 text-white ring-brand-600"
                : "bg-white text-slate-600 ring-slate-200 hover:ring-slate-300 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700",
            )}
          >
            {i}
          </button>
        );
      })}
    </div>
  );
}

/** Shared contact form used by manual add, card review and the lead drawer. */
export function LeadForm({ value, onChange, compact }: { value: LeadInput; onChange: (v: LeadInput) => void; compact?: boolean }) {
  const { settings } = useData();
  const set = (k: keyof LeadInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    onChange({ ...value, [k]: e.target.value });

  return (
    <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
      <Field label="Full name"><input className="field" value={value.name ?? ""} onChange={set("name")} placeholder="Dr. Priya Sharma" /></Field>
      <Field label="Company"><input className="field" value={value.company ?? ""} onChange={set("company")} placeholder="Apollo Hospitals" /></Field>
      <Field label="Designation"><input className="field" value={value.title ?? ""} onChange={set("title")} placeholder="HR Manager" /></Field>
      <Field label="Mobile / WhatsApp"><input className="field" type="tel" inputMode="tel" value={value.phone ?? ""} onChange={set("phone")} placeholder="+91 98765 43210" /></Field>
      <Field label="Email"><input className="field" type="email" inputMode="email" value={value.email ?? ""} onChange={set("email")} placeholder="priya@company.com" /></Field>
      <Field label="City"><input className="field" value={value.city ?? ""} onChange={set("city")} placeholder="Mumbai" /></Field>
      {!compact && (
        <>
          <Field label="Alt. phone"><input className="field" type="tel" value={value.altPhone ?? ""} onChange={set("altPhone")} /></Field>
          <Field label="Website"><input className="field" value={value.website ?? ""} onChange={set("website")} /></Field>
          <Field label="Address" className="sm:col-span-2"><input className="field" value={value.address ?? ""} onChange={set("address")} /></Field>
        </>
      )}
      <Field label="Event">
        <input className="field" list="sampark-events" value={value.event ?? ""} onChange={set("event")} placeholder={settings.currentEvent || "Where did you meet?"} />
        <datalist id="sampark-events">{settings.events.map((e) => <option key={e} value={e} />)}</datalist>
      </Field>
      <Field label="Deal value (₹, optional)">
        <input className="field" type="number" min={0} inputMode="numeric" value={value.value ?? ""} onChange={(e) => onChange({ ...value, value: e.target.value === "" ? undefined : Number(e.target.value) })} placeholder="25000" />
      </Field>
      <div className="sm:col-span-2">
        <span className="label">How interested?</span>
        <TemperaturePicker value={value.temperature} onChange={(temperature) => onChange({ ...value, temperature })} />
      </div>
      <div className="sm:col-span-2">
        <span className="label">Interested in</span>
        <InterestPicker value={value.interests ?? []} onChange={(interests) => onChange({ ...value, interests })} />
      </div>
      <Field label="Notes" className="sm:col-span-2">
        <textarea className="field min-h-20 resize-y" value={value.notes ?? ""} onChange={set("notes")} placeholder="Needs CPR training for 40 staff in Jan; asked for AED quote…" />
      </Field>
    </div>
  );
}
