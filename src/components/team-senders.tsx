"use client";
import { useState } from "react";
import { toast } from "sonner";
import { Check, Plus, Trash2, UsersRound } from "lucide-react";
import { cn, normalizePhone, phoneKey, uid } from "@/lib/utils";
import { useData } from "./data-provider";
import { Avatar, Button } from "./ui";

/** Preferences: the team's WhatsApp numbers, and which one this device sends from. */
export function TeamSenders() {
  const { settings, saveSettings, sender, setSender } = useData();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");

  const add = async () => {
    const n = name.trim(), p = phone.trim();
    if (!n) return toast.error("Enter the person's name");
    if (normalizePhone(p, settings.defaultCountryCode).length < 11) return toast.error("Enter their full WhatsApp number");
    if (settings.senders.some((s) => phoneKey(s.phone) === phoneKey(p))) return toast.error("That number is already in the list");
    if (settings.senders.some((s) => s.name.toLowerCase() === n.toLowerCase())) return toast.error("That name is already in the list", { description: "Use a different name, e.g. add the surname." });
    await saveSettings({ senders: [...settings.senders, { id: uid("snd_"), name: n, phone: p }] });
    setName(""); setPhone("");
    toast.success(`${n} added`);
  };

  return (
    <section className="tone-panel tone-emerald rounded-[18px] p-5 sm:p-6 animate-slide-up">
      <h2 className="mb-1 flex items-center gap-2 font-bold"><UsersRound className="tone-text size-4" /> Team WhatsApp numbers</h2>
      <p className="mb-4 text-sm text-slate-500">Add everyone who sends messages. Then, on each phone or laptop, tap the person who uses it. Messages are signed with their name and number.</p>
      <ul className="space-y-2">
        {settings.senders.map((s) => {
          const mine = s.id === sender?.id;
          return (
            <li key={s.id} className={cn("flex items-center gap-3 rounded-2xl border p-3", mine ? "border-emerald-500/50 bg-emerald-500/10" : "border-white/[0.08]")}>
              <Avatar name={s.name} size="sm" />
              <div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold">{s.name}</div><div className="truncate text-xs text-slate-400">{s.phone}</div></div>
              {mine
                ? <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-500"><Check className="size-3.5" /> This device</span>
                : <Button size="sm" variant="outline" onClick={() => { setSender(s.id); toast.success(`This device now sends as ${s.name}`); }}>Use <span className="hidden sm:inline">on this device</span><span className="sm:hidden">here</span></Button>}
              <Button size="icon" variant="ghost" aria-label={`Remove ${s.name}`} onClick={async () => { if (!window.confirm(`Remove ${s.name} from the team list?`)) return; if (mine) setSender(null); await saveSettings({ senders: settings.senders.filter((x) => x.id !== s.id) }); }}><Trash2 className="size-4" /></Button>
            </li>
          );
        })}
      </ul>
      <form onSubmit={(e) => { e.preventDefault(); add(); }} className="mt-3 flex flex-col gap-2 sm:flex-row">
        <input className="field flex-1" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" aria-label="Team member name" />
        <input className="field flex-1" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="WhatsApp number, e.g. 98xxxxxxxx" aria-label="Team member WhatsApp number" />
        <Button type="submit" variant="primary"><Plus className="size-4" /> Add</Button>
      </form>
      <p className="mt-3 text-xs text-slate-500">WhatsApp always sends from the number that is logged in to WhatsApp on that phone or laptop, so pick the matching person on each one.</p>
    </section>
  );
}
