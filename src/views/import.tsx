"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  ArrowLeft, ArrowRight, CheckCircle2, ClipboardPaste, Copy, Download, FileSpreadsheet, FileUp, Info, Kanban, MessageCircleHeart, Sparkles, Users,
} from "lucide-react";
import { useData, type CreateLeadsResponse } from "@/components/data-provider";
import { Button, Field, PageHeader, Toggle } from "@/components/ui";
import { IMPORT_FIELDS, parseFile, parseText, rowsToLeads, type FieldKey, type ParsedSheet } from "@/lib/import-parse";
import { cn, emailKey, phoneKey } from "@/lib/utils";
import { saveFile } from "@/lib/files";
import { suggestInterests } from "@/lib/smart";
import { useRouter } from "@/components/router";
import { SendPanel } from "@/components/send-panel";
import { useMailStatus } from "@/components/use-mailer";

/** Interest picked for the whole list → interests that steer the suggested message (training / products / both). */
type Interest = "auto" | "training" | "products" | "both";
const INTEREST_OPTIONS: { id: Interest; label: string; interests?: string[] }[] = [
  { id: "auto", label: "Not sure" },
  { id: "training", label: "Training", interests: ["CPR Training", "First Aid Training", "AED Training"] },
  { id: "products", label: "Products", interests: ["AED Devices", "First Aid Kits", "Safety Equipment"] },
  { id: "both", label: "Both", interests: ["CPR Training", "First Aid Training", "AED Devices", "First Aid Kits"] },
];
const NEW_EVENT = "__new__";

/** Demo guest list (5 guests) — same as public/demo-guest-list.csv. Dummy phone numbers and example.com emails. */
const SAMPLE_CSV = `Name,Company,Designation,Mobile,Email,City,Event,Notes
Anupkumar Patil,Sahyadri Industries Ltd,Admin & Safety Head,+91 90000 00001,anupkumar.patil@example.com,Pune,Security 360,Wants CPR training for 80 staff (2 batches)
Dr. Sneha Kulkarni,Lotus Multispeciality Hospital,Medical Superintendent,+91 90000 00002,sneha.kulkarni@example.com,Pune,Security 360,Interested in AED SmartX + 4 AED units
Rohit Deshmukh,Orbit Tech Park,Facility Manager,+91 90000 00003,rohit.deshmukh@example.com,Mumbai,Security 360,Asked for Visitor Management System demo
Meera Joshi,Bright Future International School,Principal,+91 90000 00004,meera.joshi@example.com,Pune,Security 360,CPR + First Aid for teachers (6-hour session)
Vikram Shinde,Shinde Logistics Pvt Ltd,HR Manager,+91 90000 00005,vikram.shinde@example.com,Nashik,Security 360,Needs first aid kits for 12 warehouses`;

export default function ImportPage() {
  const { leads, settings, createLeads } = useData();
  const { go } = useRouter();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [sheet, setSheet] = useState<ParsedSheet | null>(null);
  const [mapping, setMapping] = useState<(FieldKey | null)[]>([]);
  const [fileName, setFileName] = useState("");
  const [paste, setPaste] = useState("");
  const [showPaste, setShowPaste] = useState(false);
  const [event, setEvent] = useState(settings.currentEvent);
  const [addingEvent, setAddingEvent] = useState(false);
  const [interest, setInterest] = useState<Interest>("auto");
  const [note, setNote] = useState("");
  const [skipDup, setSkipDup] = useState(true);
  const [emailAll, setEmailAll] = useState(false);
  const { ready: mailReady } = useMailStatus();
  const [withKnown, setWithKnown] = useState(false);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CreateLeadsResponse | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Settings arrive asynchronously on a direct page load — adopt the current event once known.
  useEffect(() => { setEvent((e) => e || settings.currentEvent); }, [settings.currentEvent]);

  const load = (s: ParsedSheet, name: string) => {
    if (!s.rows.length) return toast.error("No rows found", { description: "Check that the file has data below the header row." });
    setSheet(s);
    setMapping(s.mapping);
    setFileName(name);
    setStep(2);
  };

  const onFile = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    try {
      load(await parseFile(file), file.name);
    } catch (e) {
      toast.error("Could not read this file", { description: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const parsed = useMemo(() => (sheet ? rowsToLeads(sheet, mapping) : []), [sheet, mapping]);
  const analysis = useMemo(() => {
    const emails = new Set(leads.map((l) => emailKey(l.email)).filter(Boolean));
    const phones = new Set(leads.map((l) => phoneKey(l.phone)).filter(Boolean));
    let dup = 0, invalid = 0, reachable = 0;
    for (const l of parsed) {
      if (!l.name && !l.email && !l.phone && !l.company) { invalid++; continue; }
      if ((l.email && emails.has(emailKey(l.email))) || (l.phone && phoneKey(l.phone) && phones.has(phoneKey(l.phone)))) dup++;
      if (l.email || l.phone) reachable++;
    }
    return { dup, invalid, reachable, valid: parsed.length - invalid };
  }, [parsed, leads]);

  const hasNameish = mapping.some((m) => m === "name" || m === "firstName" || m === "company");
  const hasContact = mapping.some((m) => m === "phone" || m === "email");

  const runImport = async () => {
    setBusy(true);
    try {
      // Interest chosen for the whole list wins; otherwise keep the sheet's, else guess from company / designation.
      const chosen = INTEREST_OPTIONS.find((o) => o.id === interest)?.interests;
      const extra = note.trim();
      const withInterests = parsed.map((l) => ({
        ...l,
        interests: chosen ?? (l.interests?.length ? l.interests : suggestInterests(l)),
        notes: extra ? [l.notes, extra].filter(Boolean).join("\n") : l.notes,
      }));
      const res = await createLeads(withInterests, { source: "import", event: event.trim() || undefined, skipDuplicates: skipDup });
      setResult(res);
      setWithKnown(false);
      setStep(3); // the send screen; it emails everyone by itself when that was switched on
    } catch {
      /* error toast shown by the data layer */
    } finally {
      setBusy(false);
    }
  };

  const reset = () => { setStep(1); setSheet(null); setResult(null); setPaste(""); setShowPaste(false); };

  return (
    <div>
      <PageHeader
        title="Import guest list"
        subtitle="Excel, CSV, Google Sheets export, vCards (.vcf) or pasted text. Columns are matched automatically."
        actions={step === 1 && (
          <>
            <Button variant="ghost" onClick={async () => { if (!(await saveFile("demo-guest-list.csv", SAMPLE_CSV, "text/csv"))) toast.error("Download blocked", { description: "Use “Try demo list” instead." }); }}><Download className="size-4" /> Demo list (5 guests)</Button>
            <Button variant="outline" onClick={() => load(parseText(SAMPLE_CSV), "demo-guest-list.csv")}><Users className="size-4" /> Try demo list</Button>
          </>
        )}
      />

      {/* Stepper */}
      <ol className="mb-6 flex items-center gap-2 text-sm font-semibold animate-slide-up">
        {["Upload", "Match columns", "Done"].map((label, i) => {
          const n = (i + 1) as 1 | 2 | 3;
          return (
            <li key={label} className="flex items-center gap-2">
              <span className={cn("grid size-7 place-items-center rounded-full text-xs transition", step >= n ? "brand-gradient text-white" : "bg-slate-200 text-slate-500 dark:bg-slate-800")}>
                {step > n ? <CheckCircle2 className="size-4" /> : n}
              </span>
              <span className={cn(step >= n ? "text-slate-900 dark:text-white" : "text-slate-400")}>{label}</span>
              {i < 2 && <span className="mx-1 h-px w-6 bg-slate-200 sm:w-12 dark:bg-slate-700" />}
            </li>
          );
        })}
      </ol>

      {step === 1 && (
        <div className="grid gap-4 lg:grid-cols-3">
          <div
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); onFile(e.dataTransfer.files[0]); }}
            onClick={() => fileRef.current?.click()}
            className={cn(
              "group cursor-pointer rounded-3xl border-2 border-dashed p-10 text-center transition lg:col-span-2 animate-slide-up",
              drag ? "border-brand-500 bg-brand-50/60 dark:bg-brand-500/10" : "border-slate-200 bg-white/60 hover:border-brand-300 dark:border-slate-800 dark:bg-ink-950/80 dark:backdrop-blur-md",
            )}
          >
            <div className="mx-auto grid size-16 place-items-center rounded-2xl bg-emerald-50 transition group-hover:scale-105 dark:bg-emerald-500/10">
              <FileSpreadsheet className="size-8 text-emerald-600" />
            </div>
            <h2 className="mt-5 text-lg font-bold">Drop your guest list here</h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">or click to browse · .xlsx · .xls · .csv · .vcf · .ods</p>
            <Button variant="primary" className="mt-6" loading={busy}><FileUp className="size-4" /> Choose file</Button>
            <input ref={fileRef} type="file" hidden accept=".csv,.tsv,.txt,.xlsx,.xls,.xlsm,.ods,.vcf,text/csv,text/vcard" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />
          </div>

          <div className="tone-panel tone-sky rounded-[18px] p-5 animate-slide-up" style={{ animationDelay: "80ms" }}>
            <button onClick={() => setShowPaste((s) => !s)} className="flex w-full items-center gap-3 text-left">
              <span className="grid size-10 place-items-center rounded-xl bg-sky-50 text-sky-600 dark:bg-sky-500/10"><ClipboardPaste className="size-5" /></span>
              <div>
                <div className="font-bold">Paste from a sheet</div>
                <div className="text-xs text-slate-500">Copy rows from Excel / Google Sheets</div>
              </div>
            </button>
            {showPaste && (
              <div className="mt-4 animate-fade-in">
                <textarea value={paste} onChange={(e) => setPaste(e.target.value)} rows={7} className="field font-mono text-xs" placeholder={"Name\tCompany\tMobile\nRavi Kumar\tABC Ltd\t9876543210"} />
                <Button className="mt-2 w-full" variant="secondary" disabled={!paste.trim()} onClick={() => load(parseText(paste), "Pasted data")}>Continue</Button>
              </div>
            )}
            <div className="mt-5 space-y-2.5 border-t border-slate-100 pt-4 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <p className="flex gap-2"><Sparkles className="size-3.5 shrink-0 text-brand-500" /> Headers like “Mobile No.”, “Organisation”, “Guest Name” are recognised automatically.</p>
              <p className="flex gap-2"><Users className="size-3.5 shrink-0 text-brand-500" /> Duplicates (same phone or email) are detected and skipped.</p>
              <p className="flex gap-2"><Copy className="size-3.5 shrink-0 text-brand-500" /> Phone contacts? Export them as a .vcf and drop it here.</p>
            </div>
          </div>
        </div>
      )}

      {step === 2 && sheet && (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="tone-panel tone-violet overflow-hidden rounded-[18px] lg:col-span-2 animate-slide-up">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
              <div>
                <div className="font-bold">{fileName}</div>
                <div className="text-xs text-slate-500">{sheet.rows.length} rows · pick what each column contains</div>
              </div>
              <Button variant="ghost" size="sm" onClick={reset}><ArrowLeft className="size-3.5" /> Change file</Button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-ink-950/80 dark:backdrop-blur-md">
                    {sheet.headers.map((h, i) => (
                      <th key={i} className="min-w-40 px-3 py-3 text-left align-top font-normal">
                        <div className="mb-1.5 truncate text-xs font-semibold text-slate-500">{h}</div>
                        <select
                          value={mapping[i] ?? ""}
                          onChange={(e) => setMapping((m) => m.map((x, j) => (j === i ? ((e.target.value || null) as FieldKey | null) : x)))}
                          className={cn("field py-1.5 text-xs font-semibold", mapping[i] ? "border-brand-300 bg-brand-50/50 text-brand-800 dark:border-brand-500/40 dark:bg-brand-500/10 dark:text-brand-200" : "text-slate-400")}
                        >
                          <option value="">— Skip —</option>
                          {IMPORT_FIELDS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
                        </select>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {sheet.rows.slice(0, 6).map((r, ri) => (
                    <tr key={ri}>
                      {r.map((c, ci) => (
                        <td key={ci} className={cn("max-w-56 truncate px-3 py-2.5", !mapping[ci] && "text-slate-300 dark:text-slate-600")}>{c || <span className="text-slate-300">—</span>}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {sheet.rows.length > 6 && <div className="border-t border-slate-100 px-5 py-2.5 text-xs text-slate-500 dark:border-slate-800">+ {sheet.rows.length - 6} more rows</div>}
          </div>

          <div className="space-y-4 animate-slide-up" style={{ animationDelay: "80ms" }}>
            <div className="tone-panel tone-amber rounded-[18px] p-5">
              <h3 className="font-bold">Summary</h3>
              <div className="mt-4 grid grid-cols-2 gap-2.5">
                {[
                  ["Ready", analysis.valid - (skipDup ? analysis.dup : 0), "text-emerald-600"],
                  ["Reachable", analysis.reachable, "text-sky-600"],
                  ["Duplicates", analysis.dup, "text-amber-600"],
                  ["Empty rows", analysis.invalid, "text-slate-400"],
                ].map(([l, v, c]) => (
                  <div key={l as string} className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50">
                    <div className={cn("text-2xl font-extrabold tabular-nums", c as string)}>{v as number}</div>
                    <div className="text-xs text-slate-500">{l as string}</div>
                  </div>
                ))}
              </div>
              {(!hasNameish || !hasContact) && (
                <p className="mt-3 flex gap-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
                  <Info className="size-4 shrink-0" /> {!hasNameish ? "Map a Name or Company column." : "Map a Phone or Email column so you can follow up."}
                </p>
              )}
            </div>

            <div className="tone-panel tone-emerald space-y-4 rounded-[18px] p-5">
              <Field label="Event for this list">
                {addingEvent ? (
                  <div className="flex gap-2">
                    <input className="field" autoFocus value={event} onChange={(e) => setEvent(e.target.value)} placeholder="New event name, e.g. CII Safety Summit 2026" />
                    <Button variant="ghost" size="sm" onClick={() => { setAddingEvent(false); setEvent(settings.currentEvent); }}>Cancel</Button>
                  </div>
                ) : (
                  <select className="field" value={event} onChange={(e) => { if (e.target.value === NEW_EVENT) { setAddingEvent(true); setEvent(""); } else setEvent(e.target.value); }}>
                    <option value="">No event</option>
                    {[...new Set([event, ...settings.events].filter(Boolean))].map((e) => <option key={e} value={e}>{e}</option>)}
                    <option value={NEW_EVENT}>+ Add new event…</option>
                  </select>
                )}
                <span className="mt-1 block text-xs text-slate-500">Used for every row that has no event of its own.</span>
              </Field>
              <div>
                <span className="label">Interested in</span>
                <div className="mt-1.5 grid grid-cols-4 gap-1 rounded-2xl border border-white/[0.08] bg-black/30 p-1">
                  {INTEREST_OPTIONS.map((o) => (
                    <button key={o.id} type="button" onClick={() => setInterest(o.id)} className={cn("rounded-xl py-2 text-xs font-semibold transition", interest === o.id ? "brand-gradient text-white shadow" : "text-slate-400 hover:text-slate-200")}>
                      {o.label}
                    </button>
                  ))}
                </div>
                <span className="mt-1 block text-xs text-slate-500">{interest === "auto" ? "Guessed for each contact from company and designation." : `Applied to everyone in this list, so the ${interest === "both" ? "general" : interest} message is suggested.`}</span>
              </div>
              <Field label="Note for everyone (optional)">
                <textarea className="field" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Met at stall 14, asked for a quotation" />
              </Field>
              <label className="flex items-center justify-between gap-3 text-sm">
                <span>Skip duplicates</span>
                <Toggle checked={skipDup} onChange={setSkipDup} label="Skip duplicates" />
              </label>
              {mailReady && (
                <label className="flex items-center justify-between gap-3 text-sm">
                  <span>Email everyone the follow-up now <span className="block text-xs text-slate-500">Via Zoho Mail, with the brochures attached</span></span>
                  <Toggle checked={emailAll} onChange={setEmailAll} label="Email everyone now" />
                </label>
              )}
              <Button variant="primary" size="lg" className="w-full" disabled={!analysis.valid || !hasNameish} loading={busy} onClick={runImport}>
                Import {analysis.valid - (skipDup ? analysis.dup : 0)} contacts <ArrowRight className="size-4" />
              </Button>
            </div>
          </div>
        </div>
      )}

      {step === 3 && result && (() => {
        const created = result.created.map((l) => l.id);
        const known = [...new Set(result.duplicates.map((d) => d.existing.id))].filter((id) => !created.includes(id));
        const ids = withKnown || !created.length ? [...created, ...known] : created;
        return (
          <div className="mx-auto max-w-4xl space-y-4 animate-slide-up">
            <div className="tone-card tone-emerald flex flex-wrap items-center gap-4 rounded-[18px] p-5">
              <CheckCircle2 className="size-9 shrink-0 text-emerald-600" />
              <div className="min-w-0 flex-1">
                <h2 className="text-xl font-extrabold">{result.created.length} contact{result.created.length === 1 ? "" : "s"} imported</h2>
                <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
                  {[known.length > 0 && `${known.length} were already in your leads`, result.invalid > 0 && `${result.invalid} empty rows ignored`, "saved to All Leads and Today"].filter(Boolean).join(" · ")}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => go("followups")}><MessageCircleHeart className="size-4" /> Today</Button>
                <Button size="sm" variant="outline" onClick={() => go("pipeline")}><Kanban className="size-4" /> Pipeline</Button>
                <Button size="sm" variant="ghost" onClick={reset}>Import another</Button>
              </div>
            </div>
            {ids.length > 0 && (
              <section className="tone-panel tone-emerald rounded-[18px] p-4 sm:p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-bold">Send the follow-up now</h3>
                  {created.length > 0 && known.length > 0 && (
                    <label className="flex items-center gap-2 text-xs text-slate-400"><Toggle checked={withKnown} onChange={setWithKnown} label="Include people already in your leads" /> Include {known.length} already saved</label>
                  )}
                </div>
                <SendPanel leadIds={ids} autoEmail={emailAll && created.length > 0} />
              </section>
            )}
          </div>
        );
      })()}
    </div>
  );
}
