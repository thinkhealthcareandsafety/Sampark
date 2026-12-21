import { STAGES, TEMPERATURES, WIN_BACK_GAPS, type Activity, type Channel, type Lead, type LeadInput, type LeadSource, type Settings, type Stage, type Template } from "./types";
import { emailKey, phoneKey, uid } from "./utils";

/** Pure business rules — shared by every storage backend. */

const STAGE_SET = new Set<Stage>(["new", "contacted", "converted", "lost"]);
const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** Local date as YYYY-MM-DD, `days` from today. */
export function dayFromToday(days = 0) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Local date (YYYY-MM-DD) `months` from today, clamped to the month's last day (31 Jan + 1 → 28/29 Feb). */
export function monthsFromToday(months: number) {
  const now = new Date();
  const target = new Date(now.getFullYear(), now.getMonth() + months, 1);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(now.getDate(), last));
  return `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, "0")}-${String(target.getDate()).padStart(2, "0")}`;
}

/** Days until the next reminder for a lead of this temperature. */
export const reminderGap = (t?: Lead["temperature"]) => TEMPERATURES.find((x) => x.id === (t ?? "warm"))!.days;

const clean = (v: unknown, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) : undefined) || undefined;

export function sanitizeInput(input: LeadInput): LeadInput {
  return {
    name: clean(input.name, 120),
    title: clean(input.title, 120),
    company: clean(input.company, 160),
    email: clean(input.email, 160)?.toLowerCase(),
    phone: clean(input.phone, 40),
    altPhone: clean(input.altPhone, 40),
    website: clean(input.website, 200),
    address: clean(input.address, 400),
    city: clean(input.city, 80),
    notes: clean(input.notes, 4000),
    event: clean(input.event, 120),
    owner: clean(input.owner, 80),
    interests: Array.isArray(input.interests) ? input.interests.filter((x) => typeof x === "string").slice(0, 12) : undefined,
    value: typeof input.value === "number" && isFinite(input.value) && input.value >= 0 ? input.value : undefined,
    stage: input.stage && STAGE_SET.has(input.stage) ? input.stage : undefined,
    temperature: input.temperature && TEMPERATURES.some((t) => t.id === input.temperature) ? input.temperature : undefined,
    nextFollowUpAt: isDate(input.nextFollowUpAt) ? input.nextFollowUpAt : undefined,
    source: input.source,
    cardImage: input.cardImage,
  };
}

export interface BuildResult {
  created: Lead[];
  /** Lead id for each input, in order: the new lead, or the one it duplicates (undefined for empty rows). */
  ids: (string | undefined)[];
  cards: { id: string; image: string }[];
  duplicates: { input: LeadInput; existing: Pick<Lead, "id" | "name" | "company"> }[];
  invalid: number;
}

export function buildLeads(
  inputs: LeadInput[],
  existing: Lead[],
  opts: { source: LeadSource; event?: string; owner?: string; skipDuplicates?: boolean },
): BuildResult {
  const byEmail = new Map<string, Lead>();
  const byPhone = new Map<string, Lead>();
  for (const l of existing) {
    if (l.email) byEmail.set(emailKey(l.email), l);
    if (l.phone && phoneKey(l.phone)) byPhone.set(phoneKey(l.phone), l);
  }
  const res: BuildResult = { created: [], ids: [], cards: [], duplicates: [], invalid: 0 };
  const now = new Date().toISOString();
  const event = clean(opts.event, 120);

  for (const raw of inputs) {
    const input = sanitizeInput(raw);
    if (!input.name && !input.email && !input.phone && !input.company) { res.invalid++; res.ids.push(undefined); continue; }
    const dup =
      (input.email && byEmail.get(emailKey(input.email))) ||
      (input.phone && phoneKey(input.phone) && byPhone.get(phoneKey(input.phone))) ||
      undefined;
    if (dup && opts.skipDuplicates !== false) {
      res.duplicates.push({ input, existing: { id: dup.id, name: dup.name, company: dup.company } });
      res.ids.push(dup.id);
      continue;
    }
    const source = input.source ?? opts.source;
    const id = uid("ld_");
    const lead: Lead = {
      id,
      name: input.name || input.company || input.email || input.phone || "Unnamed contact",
      title: input.title, company: input.company, email: input.email, phone: input.phone, altPhone: input.altPhone,
      website: input.website, address: input.address, city: input.city, notes: input.notes,
      event: input.event || event,
      owner: input.owner || clean(opts.owner, 80),
      interests: input.interests ?? [],
      value: input.value,
      temperature: input.temperature,
      nextFollowUpAt: input.nextFollowUpAt,
      source,
      stage: input.stage ?? "new",
      hasCardImage: !!input.cardImage,
      followUpCount: 0,
      createdAt: now,
      updatedAt: now,
      activities: [{
        id: uid("act_"),
        type: "created",
        text: { card: "Captured from business card", import: "Imported from guest list", manual: "Added manually" }[source]
          + (input.owner || opts.owner ? ` by ${input.owner || opts.owner}` : ""),
        at: now,
      }],
    };
    if (input.cardImage) res.cards.push({ id, image: input.cardImage });
    res.created.push(lead);
    res.ids.push(id);
    if (lead.email) byEmail.set(emailKey(lead.email), lead);
    if (lead.phone && phoneKey(lead.phone)) byPhone.set(phoneKey(lead.phone), lead);
  }
  return res;
}

/** Strip undefined so storage gets clean JSON. */
const strip = <T extends object>(o: T): T => JSON.parse(JSON.stringify(o));

export function withStage(lead: Lead, stage: Stage): Lead {
  if (lead.stage === stage) return lead;
  const at = new Date().toISOString();
  const act: Activity = { id: uid("act_"), type: "stage", text: `Moved to ${STAGES.find((s) => s.id === stage)?.label}`, at };
  const next: Lead = { ...lead, stage, updatedAt: at, activities: [act, ...lead.activities] };
  // Closed leads need no more reminders; re-opened ones get one. Leaving "lost" ends any win-back plan.
  if (stage === "converted" || stage === "lost") delete next.nextFollowUpAt;
  else if (stage === "contacted" && !next.nextFollowUpAt) next.nextFollowUpAt = dayFromToday(reminderGap(lead.temperature));
  if (stage !== "lost") delete next.winBackStep;
  return strip(next);
}

export function withFollowUp(lead: Lead, channel: Channel, by?: string, auto?: boolean): Lead {
  const at = new Date().toISOString();
  const label = channel === "whatsapp" ? "WhatsApp follow-up sent" : auto ? "Follow-up email sent automatically (Zoho Mail)" : "Follow-up email sent";
  let next: Lead = {
    ...lead,
    followUpCount: lead.followUpCount + 1,
    lastContactedAt: at,
    updatedAt: at,
    activities: [{ id: uid("act_"), type: "followup", channel, text: by ? `${label} by ${by}` : label, at, ...(auto ? { auto: true } : {}) }, ...lead.activities],
  };
  if (next.stage === "new") next = withStage(next, "contacted");
  // Schedule the next nudge (hot leads sooner, cold ones later).
  if (next.stage === "contacted") next.nextFollowUpAt = dayFromToday(reminderGap(next.temperature));
  // A message to a lost lead on its win-back plan counts as that round's follow-up.
  if (next.stage === "lost" && isWinBackActive(next) && isWinBackDue(next)) next = advanceWinBack(next);
  return strip(next);
}

export function withEdits(lead: Lead, patch: LeadInput & { note?: string }): Lead {
  const p = sanitizeInput(patch);
  const at = new Date().toISOString();
  let next: Lead = { ...lead };
  const editable: (keyof LeadInput)[] = ["name", "title", "company", "email", "phone", "altPhone", "website", "address", "city", "notes", "event", "owner", "interests", "value", "temperature", "nextFollowUpAt"];
  for (const k of editable) if (k in patch) (next as unknown as Record<string, unknown>)[k] = p[k];
  if (!next.name) next.name = next.company || next.email || "Unnamed contact";
  if (!next.interests) next.interests = [];
  if (p.stage && p.stage !== next.stage) next = withStage(next, p.stage);
  if (typeof patch.note === "string" && patch.note.trim()) {
    next.activities = [{ id: uid("act_"), type: "note", text: patch.note.trim().slice(0, 2000), at }, ...next.activities];
  }
  next.updatedAt = at;
  return strip(next);
}

/** Upsert a template; returns the full new list and the templates that changed. */
export function upsertTemplate(list: Template[], t: Partial<Template>): { list: Template[]; changed: Template[]; saved: Template } {
  const now = new Date().toISOString();
  const channel = t.channel === "email" ? "email" : "whatsapp";
  const saved: Template = strip({
    id: t.id || uid("tpl_"),
    name: (t.name ?? "").trim().slice(0, 80) || "Untitled",
    channel,
    purpose: t.purpose ?? "general",
    subject: channel === "email" ? (t.subject ?? "").slice(0, 300) : undefined,
    body: (t.body ?? "").slice(0, 8000),
    isDefault: !!t.isDefault,
    updatedAt: now,
  });
  let next = list.some((x) => x.id === saved.id) ? list.map((x) => (x.id === saved.id ? saved : x)) : [...list, saved];
  const hasOtherDefault = next.some((x) => x.channel === channel && x.isDefault && x.id !== saved.id);
  const changed: Template[] = [saved];
  if (saved.isDefault || !hasOtherDefault) {
    next = next.map((x) => {
      if (x.channel !== channel) return x;
      const isDefault = x.id === saved.id;
      if (x.isDefault !== isDefault) {
        const y = { ...x, isDefault };
        if (x.id !== saved.id) changed.push(y);
        return y;
      }
      return x;
    });
    saved.isDefault = true;
  }
  return { list: next, changed, saved };
}

export function sanitizeSettings(prev: Settings, patch: Partial<Settings>): Settings {
  const s = { ...prev };
  const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : undefined);
  for (const k of ["companyName", "website", "brochureLink", "companyPhone", "currentEvent", "defaultCountryCode"] as const) {
    const v = str(patch[k]);
    if (v !== undefined) s[k] = v;
  }
  s.defaultCountryCode = s.defaultCountryCode.replace(/\D/g, "") || "91";
  if (Array.isArray(patch.events)) s.events = [...new Set(patch.events.map((e) => str(e, 120)).filter((e): e is string => !!e))];
  if (s.currentEvent && !s.events.includes(s.currentEvent)) s.events = [s.currentEvent, ...s.events];
  if (patch.eventInfo && typeof patch.eventInfo === "object") {
    const info: Settings["eventInfo"] = {};
    for (const [name, v] of Object.entries({ ...(prev.eventInfo ?? {}), ...patch.eventInfo })) {
      const key = str(name, 120);
      if (!key || !v || typeof v !== "object") continue;
      const venue = str(v.venue, 200) || undefined;
      const date = /^\d{4}-\d{2}-\d{2}$/.test(v.date ?? "") ? v.date : undefined;
      if (venue || date) info[key] = { ...(venue ? { venue } : {}), ...(date ? { date } : {}) };
    }
    s.eventInfo = info;
  } else s.eventInfo = s.eventInfo ?? {};
  if (Array.isArray(patch.senders)) {
    s.senders = patch.senders
      .map((x) => ({ id: str(x?.id, 40) || uid("snd_"), name: str(x?.name, 80) ?? "", phone: str(x?.phone, 40) ?? "" }))
      .filter((x) => x.name && phoneKey(x.phone));
  } else s.senders = s.senders ?? [];
  return s;
}

/** When the next reminder is due (YYYY-MM-DD) for an open, already-contacted lead. */
export function reminderDate(lead: Lead): string | undefined {
  if (lead.stage !== "contacted") return undefined;
  if (lead.nextFollowUpAt) return lead.nextFollowUpAt;
  // Leads contacted before reminders existed: derive from the last contact.
  const base = lead.lastContactedAt ? new Date(lead.lastContactedAt) : new Date(lead.updatedAt);
  base.setDate(base.getDate() + reminderGap(lead.temperature));
  return `${base.getFullYear()}-${String(base.getMonth() + 1).padStart(2, "0")}-${String(base.getDate()).padStart(2, "0")}`;
}

export const isReminderDue = (lead: Lead, today = dayFromToday()) => {
  const d = reminderDate(lead);
  return !!d && d <= today;
};

const TEMP_RANK = { hot: 0, warm: 1, cold: 2 } as const;
/** Hot first, then oldest — the order a rep should work through leads. */
export const byPriority = (a: Lead, b: Lead) =>
  TEMP_RANK[a.temperature ?? "warm"] - TEMP_RANK[b.temperature ?? "warm"] || a.createdAt.localeCompare(b.createdAt);


/* ─────────────── Win-back plan for lost leads (1 → 2 → 3 months apart, then stop) ─────────────── */

export const isWinBackActive = (lead: Lead) => lead.stage === "lost" && lead.winBackStep !== undefined && lead.winBackStep < WIN_BACK_GAPS.length;

export const isWinBackDue = (lead: Lead, today = dayFromToday()) =>
  isWinBackActive(lead) && !!lead.nextFollowUpAt && lead.nextFollowUpAt <= today;

const note = (text: string): Activity => ({ id: uid("act_"), type: "note", text, at: new Date().toISOString() });

/** Starts the plan: first follow-up 1 month from today. */
export function startWinBack(lead: Lead): Lead {
  return strip({
    ...lead,
    winBackStep: 0,
    nextFollowUpAt: monthsFromToday(WIN_BACK_GAPS[0]),
    updatedAt: new Date().toISOString(),
    activities: [note("Win-back plan started: follow up after 1 month, then 2 months later, then a final one 3 months after that"), ...lead.activities],
  });
}

/** Records one win-back follow-up and schedules the next (or finishes after the third). */
export function advanceWinBack(lead: Lead, outcome?: string): Lead {
  const done = (lead.winBackStep ?? 0) + 1;
  const next: Lead = { ...lead, winBackStep: done, updatedAt: new Date().toISOString() };
  const label = `Win-back follow-up ${done} of ${WIN_BACK_GAPS.length}${outcome ? `: ${outcome}` : ""}`;
  if (done >= WIN_BACK_GAPS.length) {
    delete next.nextFollowUpAt;
    next.activities = [note(`${label}. Win-back plan finished.`), ...lead.activities];
  } else {
    next.nextFollowUpAt = monthsFromToday(WIN_BACK_GAPS[done]);
    next.activities = [note(`${label}. Next in ${WIN_BACK_GAPS[done]} months.`), ...lead.activities];
  }
  return strip(next);
}

export function stopWinBack(lead: Lead): Lead {
  const next: Lead = { ...lead, winBackStep: WIN_BACK_GAPS.length, updatedAt: new Date().toISOString(), activities: [note("Win-back plan stopped"), ...lead.activities] };
  delete next.nextFollowUpAt;
  return strip(next);
}
