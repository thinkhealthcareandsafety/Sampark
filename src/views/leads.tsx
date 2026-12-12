"use client";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { CalendarDays, Download, Mail, MessageCircle, Phone, Search, Send, Tag, Trash2, UserPlus, Users, X } from "lucide-react";
import { useData } from "@/components/data-provider";
import { useDialog } from "@/components/dialogs";
import { useRouter } from "@/components/router";
import { copyText, saveFile } from "@/lib/files";
import { LeadForm } from "@/components/lead-form";
import { STAGE_STYLE, Avatar, Button, EmptyState, Modal, PageHeader, StageBadge } from "@/components/ui";
import { STAGES, type LeadInput, type LeadSource, type Stage } from "@/lib/types";
import { cn, leadsToCSV, relativeTime } from "@/lib/utils";

export default function LeadsPage() {
  const { params } = useRouter();
  const dialog = useDialog();
  const { leads, settings, ready, openLead, openFollowUp, moveStage, deleteLeads, setEvent, createLeads } = useData();
  const [q, setQ] = useState("");
  const [stage, setStage] = useState<Stage | "">("");
  const [event, setEventFilter] = useState(params.event ?? "");
  const [source, setSource] = useState<LeadSource | "">("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState(params.add === "1");
  const [draft, setDraft] = useState<LeadInput>({});
  const [busy, setBusy] = useState(false);

  // Navigation from the dashboard can pass a filter / open the add form.
  useEffect(() => {
    if (params.event !== undefined) setEventFilter(params.event);
    if (params.add === "1") setAdding(true);
  }, [params]);

  useEffect(() => { if (adding) setDraft({ event: settings.currentEvent || undefined }); }, [adding, settings.currentEvent]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return leads.filter((l) =>
      (!stage || l.stage === stage) && (!event || l.event === event) && (!source || l.source === source) &&
      (!s || [l.name, l.company, l.email, l.phone, l.city, l.title, l.notes].some((v) => v?.toLowerCase().includes(s))),
    );
  }, [leads, q, stage, event, source]);

  const ids = [...selected].filter((id) => filtered.some((l) => l.id === id));
  const allChecked = filtered.length > 0 && ids.length === filtered.length;
  const toggle = (id: string) => setSelected((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const clearSel = () => setSelected(new Set());

  const saveNew = async (followUp: boolean) => {
    if (!draft.name && !draft.phone && !draft.email) return toast.error("Add at least a name, phone or email");
    setBusy(true);
    try {
      const res = await createLeads([draft], { source: "manual", event: draft.event });
      if (res.duplicates.length) {
        toast.warning(`${res.duplicates[0].existing.name} already exists`, { action: { label: "Open", onClick: () => openLead(res.duplicates[0].existing.id) } });
      } else {
        toast.success("Lead added");
        setAdding(false);
        if (followUp && res.created[0]) openFollowUp(res.created[0].id);
      }
    } catch {
      /* error toast shown by the data layer */
    } finally {
      setBusy(false);
    }
  };

  const exportCsv = async () => {
    const rows = ids.length ? filtered.filter((l) => selected.has(l.id)) : filtered;
    const csv = leadsToCSV(rows);
    if (await saveFile(`sampark-leads-${new Date().toISOString().slice(0, 10)}.csv`, csv)) toast.success(`Exported ${rows.length} leads`);
    else if (await copyText(csv)) toast.success("Download blocked — CSV copied to clipboard instead", { description: "Paste it into Excel or Google Sheets." });
    else toast.error("Export blocked by the browser");
  };

  const filtersActive = q || stage || event || source;

  return (
    <div>
      <PageHeader
        title="All leads"
        subtitle={`${filtered.length} of ${leads.length} contacts`}
        actions={
          <>
            <Button variant="outline" onClick={exportCsv} disabled={!filtered.length}>
              <Download className="size-4" /> Export
            </Button>
            <Button variant="primary" onClick={() => setAdding(true)}><UserPlus className="size-4" /> Add lead</Button>
          </>
        }
      />

      {/* Filters */}
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center animate-slide-up">
        <div className="relative flex-1 sm:max-w-xs">
          <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, company, phone…" className="field py-2 pl-9" />
        </div>
        <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
          {[{ id: "", label: "All" }, ...STAGES].map((s) => (
            <button key={s.id} onClick={() => setStage(s.id as Stage | "")} className={cn("shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold transition", s.id ? STAGE_STYLE[s.id as Stage].tone : "tone-brand", stage === s.id ? "tone-card text-white" : "tone-text border-white/10 bg-black/30 hover:border-white/25")}>
              {s.label} <span className="ml-0.5 opacity-60">{s.id ? leads.filter((l) => l.stage === s.id).length : leads.length}</span>
            </button>
          ))}
        </div>
        <select value={event} onChange={(e) => setEventFilter(e.target.value)} className="field w-auto py-2 text-xs">
          <option value="">All events</option>
          {settings.events.map((e) => <option key={e} value={e}>{e}</option>)}
        </select>
        <select value={source} onChange={(e) => setSource(e.target.value as LeadSource | "")} className="field w-auto py-2 text-xs">
          <option value="">All sources</option>
          <option value="card">Business card</option>
          <option value="import">Imported</option>
          <option value="manual">Manual</option>
        </select>
        {filtersActive && <Button variant="ghost" size="sm" onClick={() => { setQ(""); setStage(""); setEventFilter(""); setSource(""); }}><X className="size-3.5" /> Clear</Button>}
      </div>

      {/* Bulk bar */}
      {ids.length > 0 && (
        <div className="sticky top-[72px] z-10 mb-3 flex flex-wrap items-center gap-2 rounded-2xl bg-slate-900 px-4 py-2.5 text-white shadow-lg animate-pop dark:bg-white dark:text-slate-900">
          <span className="mr-2 text-sm font-bold">{ids.length} selected</span>
          <select onChange={(e) => { if (e.target.value) { moveStage(ids, e.target.value as Stage); toast.success(`Moved ${ids.length} leads`); clearSel(); } e.target.value = ""; }} className="rounded-lg bg-white/10 px-2 py-1.5 text-xs font-semibold outline-none dark:bg-slate-900/10" defaultValue="">
            <option value="" disabled>Move to…</option>
            {STAGES.map((s) => <option key={s.id} value={s.id} className="text-slate-900">{s.label}</option>)}
          </select>
          <button onClick={async () => {
            const ev = await dialog.prompt({ title: `Tag ${ids.length} lead${ids.length === 1 ? "" : "s"} with an event`, input: { placeholder: "e.g. Safety Expo Mumbai 2026", initial: settings.currentEvent, suggestions: settings.events } });
            if (ev !== null) { await setEvent(ids, ev); toast.success("Event updated"); clearSel(); }
          }} className="flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-semibold hover:bg-white/20 dark:bg-slate-900/10">
            <Tag className="size-3.5" /> Tag event
          </button>
          <div className="flex-1" />
          <button onClick={async () => {
            if (await dialog.confirm({ title: `Delete ${ids.length} lead${ids.length === 1 ? "" : "s"}?`, text: "They will be removed for everyone. This cannot be undone.", confirmLabel: "Delete", danger: true })) {
              await deleteLeads(ids); toast.success("Deleted"); clearSel();
            }
          }} className="flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-red-300 hover:bg-red-500/20 dark:text-red-600">
            <Trash2 className="size-3.5" /> Delete
          </button>
          <button onClick={clearSel} className="grid size-7 place-items-center rounded-lg hover:bg-white/10" aria-label="Clear selection"><X className="size-4" /></button>
        </div>
      )}

      {ready && !leads.length ? (
        <div className="surface"><EmptyState icon={Users} title="No leads yet" text="Scan a business card, import a guest list or add someone manually." action={<Button variant="primary" onClick={() => setAdding(true)}><UserPlus className="size-4" /> Add your first lead</Button>} /></div>
      ) : (
        <>
          {/* Desktop table */}
          <div className="surface hidden overflow-hidden md:block animate-slide-up">
            <table className="w-full text-sm">
              <thead className="border-b border-white/[0.08] bg-black/30 text-left text-xs font-semibold text-slate-400">
                <tr>
                  <th className="w-10 py-3 pl-4"><input type="checkbox" checked={allChecked} onChange={() => setSelected(allChecked ? new Set() : new Set(filtered.map((l) => l.id)))} className="size-4 accent-brand-600" /></th>
                  <th className="py-3 pr-3">Contact</th>
                  <th className="py-3 pr-3">Reach</th>
                  <th className="hidden py-3 pr-3 xl:table-cell">Event</th>
                  <th className="py-3 pr-3">Stage</th>
                  <th className="py-3 pr-3">Last activity</th>
                  <th className="py-3 pr-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {filtered.map((l) => (
                  <tr key={l.id} className={cn("group cursor-pointer transition [background:linear-gradient(90deg,color-mix(in_oklab,var(--tone)_16%,transparent),color-mix(in_oklab,var(--tone)_3%,transparent)_60%)] hover:[background:linear-gradient(90deg,color-mix(in_oklab,var(--tone)_26%,transparent),color-mix(in_oklab,var(--tone)_6%,transparent)_60%)]", STAGE_STYLE[l.stage].tone, selected.has(l.id) && "outline outline-1 -outline-offset-1 outline-brand-500/50")} onClick={() => openLead(l.id)}>
                    <td className="py-3 pl-4 shadow-[inset_3px_0_0_var(--tone)]" onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={selected.has(l.id)} onChange={() => toggle(l.id)} className="size-4 accent-brand-600" /></td>
                    <td className="py-3 pr-3">
                      <div className="flex items-center gap-3">
                        <Avatar name={l.name} size="sm" />
                        <div className="min-w-0">
                          <div className="truncate font-semibold">{l.name}</div>
                          <div className="max-w-64 truncate text-xs text-slate-500">{[l.title, l.company].filter(Boolean).join(" · ") || "—"}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 pr-3 text-xs text-slate-600 dark:text-slate-300">
                      {l.phone && <div className="flex items-center gap-1.5"><Phone className="size-3 text-slate-400" />{l.phone}</div>}
                      {l.email && <div className="flex max-w-52 items-center gap-1.5 truncate"><Mail className="size-3 shrink-0 text-slate-400" />{l.email}</div>}
                    </td>
                    <td className="hidden py-3 pr-3 xl:table-cell">{l.event ? <span className="inline-flex max-w-44 items-center gap-1 truncate text-xs text-slate-500"><CalendarDays className="size-3 shrink-0" />{l.event}</span> : <span className="text-slate-300">—</span>}</td>
                    <td className="py-3 pr-3"><StageBadge stage={l.stage} /></td>
                    <td className="py-3 pr-3 text-xs text-slate-500">{relativeTime(l.lastContactedAt ?? l.createdAt)}</td>
                    <td className="py-3 pr-4 text-right" onClick={(e) => e.stopPropagation()}>
                      <Button size="sm" variant={l.stage === "new" ? "primary" : "outline"} onClick={() => openFollowUp(l.id)}><Send className="size-3.5" /> Follow up</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!filtered.length && <div className="py-12 text-center text-sm text-slate-500">No leads match these filters.</div>}
          </div>

          {/* Mobile cards */}
          <div className="space-y-2.5 md:hidden">
            {filtered.map((l) => (
              <div key={l.id} className={cn("tone-card flex items-center gap-3 rounded-[18px] p-3.5", STAGE_STYLE[l.stage].tone)} onClick={() => openLead(l.id)}>
                <Avatar name={l.name} />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold">{l.name}</div>
                  <div className="truncate text-xs text-slate-500">{l.company || l.phone || l.email}</div>
                  <div className="mt-1.5"><StageBadge stage={l.stage} /></div>
                </div>
                <div className="flex flex-col gap-1.5" onClick={(e) => e.stopPropagation()}>
                  <Button size="icon" variant="primary" onClick={() => openFollowUp(l.id)} aria-label="Follow up"><Send className="size-4" /></Button>
                  {l.phone && <a href={`tel:${l.phone}`} className="grid size-9 place-items-center rounded-xl border border-slate-200 dark:border-slate-700" aria-label="Call"><Phone className="size-4" /></a>}
                </div>
              </div>
            ))}
            {!filtered.length && <div className="py-12 text-center text-sm text-slate-500">No leads match these filters.</div>}
          </div>
        </>
      )}

      <Modal
        open={adding}
        onClose={() => setAdding(false)}
        title="Add a lead"
        subtitle="Met someone without a card? Add them in seconds."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setAdding(false)}>Cancel</Button>
            <Button variant="outline" onClick={() => saveNew(false)} loading={busy}>Save</Button>
            <Button variant="primary" onClick={() => saveNew(true)} loading={busy}><MessageCircle className="size-4" /> Save & follow up</Button>
          </>
        }
      >
        <LeadForm value={draft} onChange={setDraft} />
      </Modal>
    </div>
  );
}

