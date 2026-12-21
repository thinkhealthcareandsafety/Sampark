"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  AlertCircle, Camera, CheckCircle2, ChevronDown, ImagePlus, Loader2, Mail, MousePointerClick, Phone, QrCode, RotateCcw, ScanLine,
  MessageCircle, PenLine, ShieldCheck, Sparkles, Trash2, Upload, Wand2,
} from "lucide-react";
import { useData } from "@/components/data-provider";
import { LeadForm } from "@/components/lead-form";
import { CameraCapture } from "@/components/camera-capture";
import { TemperaturePicker } from "@/components/lead-bits";
import { LeadSendButtons, SendPanel, SenderPicker } from "@/components/send-panel";
import { Avatar, Badge, Button, PageHeader, Toggle, buttonClass } from "@/components/ui";
import { compressImage, readBusinessCard, storageCopy } from "@/lib/card-client";
import { onCardFiles, takeCardFiles } from "@/lib/card-inbox";
import { useAutoEmail, useMailStatus, useWhatsAppLink } from "@/components/use-mailer";
import { suggestInterests } from "@/lib/smart";
import type { Lead, LeadInput, ScannedContact } from "@/lib/types";
import { cn, isValidEmail, uid } from "@/lib/utils";

interface Contact { key: string; data: LeadInput; open: boolean; saved?: boolean; leadId?: string; lines: string[]; target: FillField }
interface Item {
  id: string;
  image: string;
  status: "reading" | "ready" | "error" | "saved";
  method?: "qr" | "ocr";
  progress?: number;
  error?: string;
  contacts: Contact[];
}

type FillField = "name" | "title" | "company" | "phone" | "email" | "city" | "address" | "notes";
const FILL_FIELDS: { id: FillField; label: string }[] = [
  { id: "name", label: "Name" }, { id: "title", label: "Designation" }, { id: "company", label: "Company" }, { id: "phone", label: "Phone" },
  { id: "email", label: "Email" }, { id: "city", label: "City" }, { id: "address", label: "Address" }, { id: "notes", label: "Notes" },
];

const toLead = (c: ScannedContact, event: string): LeadInput => {
  const base: LeadInput = {
    name: c.name, title: c.title, company: c.company,
    email: c.emails[0], phone: c.phones[0], altPhone: c.phones[1],
    website: c.website, address: c.address, city: c.city, notes: c.notes,
    event: event || undefined, source: "card",
  };
  return { ...base, interests: suggestInterests(base) };
};

/** Next empty field — so tapping lines fills the form top-to-bottom. */
const nextTarget = (d: LeadInput): FillField => FILL_FIELDS.find((f) => !d[f.id])?.id ?? "notes";

export default function ScanPage() {
  const { leads, settings, createLeads, updateLead, logFollowUp, openFollowUp } = useData();
  const [items, setItems] = useState<Item[]>([]);
  const [drag, setDrag] = useState(false);
  const [openComposer, setOpenComposer] = useState(true);
  const [autoEmail, setAutoEmailState] = useState(true);
  const [saving, setSaving] = useState(false);
  const { ready: mailReady } = useMailStatus();
  const sendAutoEmail = useAutoEmail();
  const waLinkFor = useWhatsAppLink();

  useEffect(() => { setAutoEmailState(localStorage.getItem("sampark-auto-email") !== "0"); }, []);
  const setAutoEmail = (v: boolean) => { setAutoEmailState(v); try { localStorage.setItem("sampark-auto-email", v ? "1" : "0"); } catch { /* ignore */ } };
  const cameraRef = useRef<HTMLInputElement>(null);
  const uploadRef = useRef<HTMLInputElement>(null);
  const [cameraOpen, setCameraOpen] = useState(false);

  /** A blank contact form (no card photo) for typing details in by hand. */
  const addManual = () => {
    setItems((prev) => [{ id: uid(), image: "", status: "ready", contacts: [{ key: uid(), data: { event: settings.currentEvent || undefined, source: "manual" }, lines: [], open: true, target: "name" }] }, ...prev]);
    setTimeout(() => document.getElementById("scan-queue")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  };

  const patch = (id: string, fn: (i: Item) => Item) => setItems((prev) => prev.map((i) => (i.id === id ? fn(i) : i)));
  const patchContact = (id: string, key: string, fn: (c: Contact) => Contact) =>
    patch(id, (i) => ({ ...i, contacts: i.contacts.map((c) => (c.key === key ? fn(c) : c)) }));

  const read = useCallback(async (id: string, image: string) => {
    patch(id, (i) => ({ ...i, status: "reading", error: undefined, progress: undefined }));
    try {
      const c = await readBusinessCard(image, (p) => patch(id, (i) => ({ ...i, progress: p })));
      const data = toLead(c, settings.currentEvent);
      const found = !!(c.name || c.company || c.emails.length || c.phones.length);
      patch(id, (i) => ({
        ...i,
        status: "ready",
        method: c.method,
        contacts: [{ key: uid(), data, lines: c.lines, open: !c.name || !found, target: nextTarget(data) }],
      }));
    } catch (e) {
      const msg = (e as Error)?.message || "Could not read this photo";
      patch(id, (i) => ({ ...i, status: "error", error: /fetch|network|load/i.test(msg) ? "The card reader could not start. Check your connection and retry." : msg }));
    }
  }, [settings.currentEvent]);

  const addFiles = async (files: FileList | File[]) => {
    const list = [...files].filter((f) => f.type.startsWith("image/") || /\.(jpe?g|png|webp|gif|bmp)$/i.test(f.name));
    if (!list.length) return toast.error("Please choose image files (JPG, PNG, WEBP)");
    for (const file of list) {
      const id = uid();
      try {
        const image = await compressImage(file);
        setItems((prev) => [{ id, image, status: "reading", contacts: [] }, ...prev]);
        read(id, image);
      } catch {
        toast.error(`Couldn't open ${file.name}`, { description: "Try a JPG or PNG photo (iPhone HEIC: set Camera › Formats › Most Compatible)." });
      }
    }
  };

  // Photos picked with the header "Scan card" button (from any page).
  const addFilesRef = useRef(addFiles);
  addFilesRef.current = addFiles;
  useEffect(() => {
    const take = () => { const f = takeCardFiles(); if (f.length) addFilesRef.current(f); };
    take();
    return onCardFiles(take);
  }, []);

  const fillFromLine = (itemId: string, c: Contact, line: string) => {
    const f = c.target;
    let value = line;
    if (f === "email") value = line.match(/[\w.%+-]+@[\w.-]+\.[a-z]{2,}/i)?.[0] ?? line.replace(/\s/g, "");
    if (f === "phone") value = line.match(/\+?\d[\d\s().-]{7,}\d/)?.[0] ?? line;
    const prev = c.data[f];
    const data: LeadInput = { ...c.data, [f]: (f === "notes" || f === "address") && prev ? `${prev}${f === "notes" ? "\n" : ", "}${value}` : value };
    if (f === "phone" && c.data.phone && !c.data.altPhone && c.data.phone !== value) { data.phone = c.data.phone; data.altPhone = value; }
    patchContact(itemId, c.key, (x) => ({ ...x, data: { ...data, interests: x.data.interests?.length ? x.data.interests : suggestInterests(data) }, target: f === "notes" || f === "address" ? f : nextTarget(data) }));
  };

  /**
   * Saves contacts, then sends. `via` is the button pressed: plain Save follows the two switches above;
   * "whatsapp" has already opened the chat (this records it); "email" sends the email now.
   */
  const saveContacts = async (targets: { itemId: string; key: string; data: LeadInput; image: string }[], via: "save" | "whatsapp" | "email" = "save") => {
    if (!targets.length) return;
    const bad = targets.find((t) => t.data.email && !isValidEmail(t.data.email));
    if (bad) return toast.error(`Check the email for ${bad.data.name || "this contact"}`, { description: bad.data.email });
    setSaving(true);
    try {
      const inputs = await Promise.all(targets.map(async (t) => ({ ...t.data, cardImage: t.image ? await storageCopy(t.image).catch(() => undefined) : undefined })));
      const res = await createLeads(inputs, { source: targets.every((t) => !t.image) ? "manual" : "card", event: settings.currentEvent, skipDuplicates: true });
      const idByKey = new Map(targets.map((t, i) => [t.key, res.ids[i]]));
      if (!res.ids.some(Boolean)) { toast.error("Nothing to save yet", { description: "Fill in at least a name, phone or email." }); return; }
      setItems((prev) => prev.map((i) => {
        const contacts = i.contacts.map((c) => (idByKey.get(c.key) ? { ...c, saved: true, open: false, leadId: idByKey.get(c.key) } : c));
        return { ...i, contacts, status: contacts.every((c) => c.saved) ? "saved" : i.status };
      }));

      // Already in the list: add any details that lead was missing, so it can be messaged.
      const createdIds = new Set(res.created.map((l) => l.id));
      const known: Lead[] = [];
      for (const [i, t] of targets.entries()) {
        const old = leads.find((l) => l.id === res.ids[i]);
        if (!old || createdIds.has(old.id)) continue;
        const missing = Object.fromEntries((["title", "company", "email", "phone", "city", "address"] as const).filter((k) => !old[k] && t.data[k]).map((k) => [k, t.data[k]]));
        known.push((Object.keys(missing).length && (await updateLead(old.id, missing))) || old);
      }

      const parts = res.created.length ? [`${res.created.length} lead${res.created.length === 1 ? "" : "s"} saved`] : [];
      if (known.length) parts.push(known.length === 1 ? `${known[0].name} was already in your leads` : `${known.length} already existed`);
      toast.success(parts.join(" · "));

      const all = [...res.created, ...known];
      if (via === "whatsapp") await logFollowUp(all.map((l) => l.id), "whatsapp");

      // Email through Zoho Mail (brochures attached): always for "Save & email", else when the switch is on (new leads only).
      let emailed = new Set<string>();
      const withEmail = (via === "email" ? all : autoEmail ? res.created : []).filter((l) => isValidEmail(l.email));
      if (mailReady && withEmail.length) {
        const t = toast.loading(`Sending follow-up email${withEmail.length > 1 ? "s" : ""} via Zoho Mail…`);
        const r = await sendAutoEmail(withEmail, (d, n) => n > 1 && toast.loading(`Sending emails via Zoho Mail… ${d}/${n}`, { id: t }));
        emailed = new Set(r.sent.map((l) => l.id));
        if (r.failed.length) toast.error(`${r.failed.length} email${r.failed.length > 1 ? "s" : ""} not sent`, { id: t, description: r.failed[0].error });
        else if (!r.sent.length) toast.dismiss(t);
        else toast.success(r.sent.length === 1 ? `Follow-up email sent to ${r.sent[0].name}` : `${r.sent.length} follow-up emails sent`, { id: t, description: "With the brochures attached · logged as Contacted" });
      }

      // Plain Save: open the composer so the rep can send the WhatsApp message while the contact is fresh.
      const one = res.created.length === 1 ? res.created[0] : null;
      if (via === "save" && one && openComposer && (!emailed.has(one.id) || one.phone)) openFollowUp(one.id);
    } catch {
      /* error toast shown by the data layer */
    } finally {
      setSaving(false);
    }
  };

  const pending = items.flatMap((i) => (i.status === "ready" ? i.contacts.filter((c) => !c.saved).map((c) => ({ itemId: i.id, key: c.key, data: c.data, image: i.image })) : []));
  const savedIds = [...new Set(items.flatMap((i) => i.contacts.map((c) => c.leadId)).filter((x): x is string => !!x))];
  const reading = items.filter((i) => i.status === "reading").length;

  return (
    <div>
      <PageHeader
        title="Scan business cards"
        subtitle={
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="size-3.5 text-emerald-600" /> Free card reader — runs on your device, photos never leave it. QR codes on cards are read instantly.
          </span>
        }
        actions={pending.length > 1 && (
          <Button variant="primary" onClick={() => saveContacts(pending)} loading={saving}><CheckCircle2 className="size-4" /> Save all {pending.length}</Button>
        )}
      />

      {/* Capture zone */}
      <div
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); addFiles(e.dataTransfer.files); }}
        className={cn(
          "relative overflow-hidden rounded-3xl border-2 border-dashed p-6 text-center transition sm:p-10 animate-slide-up",
          drag ? "border-brand-500 bg-brand-50/60 dark:bg-brand-500/10" : "border-slate-200 bg-white/60 dark:border-slate-800 dark:bg-ink-950/80 dark:backdrop-blur-md",
        )}
      >
        <div className="relative mx-auto mb-5 h-28 w-44">
          <div className="absolute inset-0 rotate-[-6deg] rounded-xl bg-gradient-to-br from-slate-200 to-slate-100 shadow-sm dark:from-slate-800 dark:to-slate-700" />
          <div className="absolute inset-0 rotate-[4deg] overflow-hidden rounded-xl bg-white p-3 text-left shadow-[var(--shadow-lift)] ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700">
            <div className="h-2.5 w-20 rounded bg-slate-800 dark:bg-slate-200" />
            <div className="mt-1.5 h-2 w-14 rounded bg-slate-300 dark:bg-slate-600" />
            <div className="mt-5 h-1.5 w-28 rounded bg-slate-200 dark:bg-slate-700" />
            <div className="mt-1 h-1.5 w-24 rounded bg-slate-200 dark:bg-slate-700" />
            <div className="absolute inset-x-0 h-0.5 bg-brand-500 shadow-[0_0_12px_2px_var(--brand-glow)] animate-scan" />
          </div>
        </div>
        <h2 className="text-lg font-bold">Snap or drop business cards</h2>
        <p className="mx-auto mt-1 max-w-md text-sm text-slate-500 dark:text-slate-400">Photograph each card flat and in good light. Details are filled in for you to check — tap any detected line to correct a field.</p>
        <div className="mt-6 flex flex-col justify-center gap-2.5 sm:flex-row">
          <Button variant="primary" size="lg" onClick={() => setCameraOpen(true)}><Camera className="size-5" /> Open camera</Button>
          <Button variant="outline" size="lg" onClick={() => uploadRef.current?.click()}><Upload className="size-5" /> Upload photos</Button>
          <Button variant="outline" size="lg" onClick={addManual}><PenLine className="size-5" /> Fill manually</Button>
        </div>
        <CameraCapture open={cameraOpen} onClose={() => setCameraOpen(false)} onCapture={(f) => addFiles([f])} onFallback={() => cameraRef.current?.click()} />
        <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ""; }} />
        <input ref={uploadRef} type="file" accept="image/*" multiple hidden onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ""; }} />

        <div className="mt-6 flex flex-col items-center justify-center gap-2.5 text-sm sm:flex-row sm:gap-6">
          {mailReady && (
            <label className="flex items-center gap-2.5">
              <Toggle checked={autoEmail} onChange={setAutoEmail} label="Email automatically via Zoho Mail" />
              <span>Email the follow-up automatically (Zoho Mail)</span>
            </label>
          )}
          <label className="flex items-center gap-2.5">
            <Toggle checked={openComposer} onChange={setOpenComposer} label="Open follow-up after saving" />
            <span>{mailReady ? "Then open WhatsApp message" : "Open the follow-up message right after saving"}</span>
          </label>
        </div>
        <div className="mt-4 flex justify-center"><SenderPicker /></div>
      </div>

      {reading > 0 && (
        <div className="mt-4 flex items-center gap-2 text-sm text-slate-500 animate-fade-in"><Loader2 className="size-4 animate-spin" /> Reading {reading} card photo{reading > 1 ? "s" : ""}… (the first one takes a few seconds while the reader loads)</div>
      )}

      {/* Review queue */}
      <div id="scan-queue" className="mt-6 scroll-mt-24 space-y-4">
        {items.map((item) => (
          <div key={item.id} className={cn("tone-card overflow-hidden rounded-[18px] animate-slide-up", { reading: "tone-blue", ready: "tone-amber", saved: "tone-emerald", error: "tone-rose" }[item.status as string] ?? "tone-blue")}>
            <div className="flex flex-col sm:flex-row">
              <div className="relative bg-slate-100 sm:w-64 dark:bg-slate-900">
                {item.image
                  ? <img src={item.image} alt="Business card" className="h-44 w-full object-contain sm:h-full sm:max-h-80" />
                  : <div className="flex h-28 flex-col items-center justify-center gap-1.5 text-sm text-slate-400 sm:h-full sm:min-h-44"><PenLine className="size-6" /> Manual entry</div>}
                {item.status === "reading" && (
                  <div className="absolute inset-0 overflow-hidden bg-slate-950/30">
                    <div className="absolute inset-x-0 h-1 bg-brand-500 shadow-[0_0_20px_4px_var(--brand-glow)] animate-scan" />
                  </div>
                )}
                {item.method && (
                  <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-bold text-white backdrop-blur">
                    {item.method === "qr" ? <><QrCode className="size-3" /> QR code</> : <><ScanLine className="size-3" /> Text reader</>}
                  </span>
                )}
                {item.status !== "reading" && (
                  <button
                    onClick={() => setItems((prev) => prev.filter((i) => i.id !== item.id))}
                    className="absolute top-2 right-2 grid size-7 place-items-center rounded-full bg-black/60 text-white backdrop-blur transition hover:bg-black/80"
                    aria-label="Remove photo"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                )}
              </div>

              <div className="min-w-0 flex-1 p-4 sm:p-5">
                {item.status === "reading" && (
                  <div className="flex h-full flex-col justify-center gap-3">
                    <div className="flex items-center gap-2 text-sm font-semibold"><Wand2 className="size-4 animate-pulse text-brand-600" /> Reading card{item.progress != null ? ` · ${Math.round(item.progress * 100)}%` : "…"}</div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div className="h-full rounded-full bg-brand-500 transition-all" style={{ width: `${Math.round((item.progress ?? 0.03) * 100)}%` }} />
                    </div>
                    {[80, 60, 70].map((w, i) => <div key={i} className="h-3 animate-pulse rounded bg-slate-100 dark:bg-slate-800" style={{ width: `${w}%` }} />)}
                  </div>
                )}

                {item.status === "error" && (
                  <div className="flex h-full flex-col items-start justify-center gap-3">
                    <div className="flex items-center gap-2 text-sm font-semibold text-red-600"><AlertCircle className="size-4" /> {item.error}</div>
                    <div className="flex gap-2">
                      <Button size="sm" onClick={() => read(item.id, item.image)}><RotateCcw className="size-3.5" /> Retry</Button>
                      <Button size="sm" variant="ghost" onClick={() => patch(item.id, (i) => ({ ...i, status: "ready", contacts: [{ key: uid(), data: { event: settings.currentEvent || undefined, source: "card" }, lines: [], open: true, target: "name" }] }))}>Enter manually</Button>
                    </div>
                  </div>
                )}

                {(item.status === "ready" || item.status === "saved") && (
                  <div className="space-y-3">
                    {item.contacts.map((c) => (
                      <div key={c.key} className={cn("rounded-2xl border p-3.5 transition", c.saved ? "border-emerald-200 bg-emerald-50/50 dark:border-emerald-500/20 dark:bg-emerald-500/5" : "border-slate-100 dark:border-slate-800")}>
                        <div className="flex items-center gap-3">
                          <Avatar name={c.data.name || c.data.company} size="sm" />
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-semibold">{c.data.name || <span className="text-slate-400">Name not found — tap a line below</span>}</div>
                            <div className="truncate text-xs text-slate-500">{[c.data.title, c.data.company].filter(Boolean).join(" · ") || "—"}</div>
                            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-500">
                              {c.data.phone && <span className="inline-flex items-center gap-1"><Phone className="size-3" />{c.data.phone}</span>}
                              {c.data.email && <span className="inline-flex items-center gap-1"><Mail className="size-3" />{c.data.email}</span>}
                            </div>
                          </div>
                          {c.saved ? (
                            <span className="flex items-center gap-1 text-sm font-semibold text-emerald-600"><CheckCircle2 className="size-4" /> Saved</span>
                          ) : (
                            <div className="flex items-center gap-1">
                              <Button size="icon" variant="ghost" onClick={() => patchContact(item.id, c.key, (x) => ({ ...x, open: !x.open }))} aria-label={c.open ? "Hide details" : "Edit details"}>
                                <ChevronDown className={cn("size-4 transition", c.open && "rotate-180")} />
                              </Button>
                            </div>
                          )}
                        </div>

                        {!c.saved && (
                          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                            <TemperaturePicker size="sm" value={c.data.temperature} onChange={(temperature) => patchContact(item.id, c.key, (x) => ({ ...x, data: { ...x.data, temperature } }))} />
                            <input
                              value={c.data.notes ?? ""}
                              onChange={(e) => patchContact(item.id, c.key, (x) => ({ ...x, data: { ...x.data, notes: e.target.value } }))}
                              placeholder="What did they ask for? e.g. CPR training for 60 staff"
                              aria-label="Quick note"
                              className="field min-w-0 flex-1 py-1.5 text-sm"
                            />
                          </div>
                        )}

                        {c.saved && c.leadId && (() => {
                          const lead = leads.find((l) => l.id === c.leadId);
                          return lead && <div className="mt-3 border-t border-emerald-500/15 pt-3"><LeadSendButtons lead={lead} /></div>;
                        })()}

                        {c.open && !c.saved && (
                          <div className="mt-4 space-y-4 border-t border-slate-100 pt-4 animate-fade-in dark:border-slate-800">
                            {c.lines.length > 0 && (
                              <div className="rounded-xl bg-slate-50 p-3 dark:bg-ink-950/80 dark:backdrop-blur-md">
                                <div className="mb-2 flex flex-wrap items-center gap-1.5 text-xs">
                                  <MousePointerClick className="size-3.5 text-slate-400" />
                                  <span className="text-slate-500">Tap a line to put it in</span>
                                  {FILL_FIELDS.map((f) => (
                                    <button
                                      key={f.id}
                                      onClick={() => patchContact(item.id, c.key, (x) => ({ ...x, target: f.id }))}
                                      className={cn(
                                        "rounded-full px-2 py-0.5 font-semibold ring-1 ring-inset transition",
                                        c.target === f.id ? "bg-brand-600 text-white ring-brand-600" : "text-slate-600 ring-slate-200 hover:ring-slate-300 dark:text-slate-300 dark:ring-slate-700",
                                      )}
                                    >
                                      {f.label}
                                    </button>
                                  ))}
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {c.lines.map((line, idx) => (
                                    <button
                                      key={idx}
                                      onClick={() => fillFromLine(item.id, c, line)}
                                      className="max-w-full truncate rounded-lg bg-white px-2 py-1 text-left text-xs ring-1 ring-slate-200 transition hover:ring-brand-400 dark:bg-slate-800 dark:ring-slate-700"
                                    >
                                      {line}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}
                            <LeadForm value={c.data} onChange={(data) => patchContact(item.id, c.key, (x) => ({ ...x, data }))} />
                          </div>
                        )}

                        {!c.saved && (() => {
                          const target = [{ itemId: item.id, key: c.key, data: c.data, image: item.image }];
                          const href = waLinkFor(c.data);
                          const badEmail = !!c.data.email && !isValidEmail(c.data.email);
                          return (
                            <div className="mt-3 flex flex-wrap items-center gap-2">
                              {href && !badEmail && !saving ? (
                                <a href={href} target="_blank" rel="noopener noreferrer" onClick={() => saveContacts(target, "whatsapp")} className={buttonClass("whatsapp", "sm")}><MessageCircle className="size-3.5" /> Save &amp; WhatsApp</a>
                              ) : (
                                <Button size="sm" variant="whatsapp" className="opacity-50" disabled={saving} onClick={() => toast.error(badEmail ? "Check the email address first" : "Add a mobile number first", { description: badEmail ? c.data.email : undefined })}><MessageCircle className="size-3.5" /> Save &amp; WhatsApp</Button>
                              )}
                              {mailReady && <Button size="sm" variant="primary" disabled={saving || !isValidEmail(c.data.email)} title={isValidEmail(c.data.email) ? undefined : "Add an email address first"} onClick={() => saveContacts(target, "email")}><Mail className="size-3.5" /> Save &amp; email</Button>}
                              <Button size="sm" variant="outline" loading={saving} onClick={() => saveContacts(target)}>Save</Button>
                            </div>
                          );
                        })()}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>

      {savedIds.length > 1 && (
        <section className="tone-panel tone-emerald mt-6 rounded-[18px] p-4 sm:p-5 animate-slide-up">
          <h2 className="mb-3 font-bold">Send to all {savedIds.length} saved cards</h2>
          <SendPanel leadIds={savedIds} showRows={false} />
        </section>
      )}

      {!items.length && (
        <div className="mt-6 grid gap-3 text-sm sm:grid-cols-3">
          {[
            [ImagePlus, "Good light, flat card", "Avoid glare and shadows; fill the frame with the card."],
            [QrCode, "QR codes win", "Cards with a contact QR code are read perfectly, instantly."],
            [Sparkles, "Smart tagging", "Event, interests and the right message are picked for you."],
          ].map(([I, t, d]) => {
            const Icon = I as typeof Sparkles;
            return (
              <div key={t as string} className="flex gap-3 rounded-2xl bg-white/60 p-4 dark:bg-ink-950/80 dark:backdrop-blur-md">
                <Icon className="mt-0.5 size-5 shrink-0 text-brand-600" />
                <div><div className="font-semibold">{t as string}</div><div className="text-slate-500 dark:text-slate-400">{d as string}</div></div>
              </div>
            );
          })}
        </div>
      )}

      {items.some((i) => i.status === "ready") && (
        <p className="mt-4 text-center text-xs text-slate-400"><Badge>Tip</Badge> Free text reading isn&apos;t perfect — give each card a quick check before saving.</p>
      )}
    </div>
  );
}
