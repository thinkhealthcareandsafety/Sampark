import { clsx, type ClassValue } from "clsx";
import type { Lead, Profile, Settings } from "./types";
import { pitchFor } from "./smart";

export function cn(...inputs: ClassValue[]) {
  return clsx(inputs);
}

export function uid(prefix = "") {
  const rand =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}${Date.now().toString(36)}${rand}`;
}

export function firstName(name?: string) {
  if (!name) return "";
  const cleaned = name
    .replace(/^(dr|mr|mrs|ms|miss|prof|er|ca|adv|capt|col)\.?\s+/i, "")
    .trim();
  const first = cleaned.split(/\s+/)[0] ?? "";
  // Cards are often printed in capitals: "ANUPKUMAR" → "Anupkumar".
  return first.length > 1 && first === first.toUpperCase() ? first[0] + first.slice(1).toLowerCase() : first;
}

/** " held at Hyatt Regency, Pune, on 26 November 2026" — or "" when nothing is known. */
export function eventDetails(info?: { venue?: string; date?: string }) {
  if (!info) return "";
  const date = info.date ? new Date(`${info.date}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "";
  if (info.venue && date) return ` held at ${info.venue}, on ${date}`;
  if (info.venue) return ` held at ${info.venue}`;
  if (date) return ` held on ${date}`;
  return "";
}

export function initials(name?: string) {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

/** Strip everything except digits; prefix the default country code for local numbers. */
export function normalizePhone(phone: string | undefined, countryCode = "91") {
  if (!phone) return "";
  const trimmed = phone.trim();
  let digits = trimmed.replace(/\D/g, "");
  if (!digits) return "";
  if (trimmed.startsWith("+")) return digits;
  if (digits.startsWith("00")) return digits.slice(2);
  digits = digits.replace(/^0+/, "");
  const cc = countryCode.replace(/\D/g, "");
  // Indian numbers: 10 digits local. Generic: assume local if <= 10 digits.
  if (digits.length <= 10 && cc) return cc + digits;
  return digits;
}

/** Key used for duplicate detection (last 10 digits). */
export function phoneKey(phone?: string) {
  const d = (phone ?? "").replace(/\D/g, "");
  return d.length >= 7 ? d.slice(-10) : "";
}

export function emailKey(email?: string) {
  return (email ?? "").trim().toLowerCase();
}

export function isValidEmail(email?: string) {
  return !!email && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

export function waLink(phone: string | undefined, text: string, countryCode = "91") {
  const num = normalizePhone(phone, countryCode);
  // api.whatsapp.com keeps emoji intact (the wa.me redirect can turn them into "�" on WhatsApp Desktop/Web).
  return `https://api.whatsapp.com/send?phone=${num}&text=${encodeURIComponent(text)}`;
}

export function mailtoLink(email: string | undefined, subject: string, body: string) {
  return `mailto:${encodeURIComponent(email ?? "")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/** Free Gmail web compose link (works on desktop and opens the Gmail app on phones). */
export function gmailLink(email: string | undefined, subject: string, body: string) {
  return `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(email ?? "")}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function relativeTime(iso?: string) {
  if (!iso) return "—";
  const diff = Date.now() - new Date(iso).getTime();
  const s = Math.round(diff / 1000);
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: d > 300 ? "numeric" : undefined });
}

export function formatINR(n?: number) {
  if (!n) return "₹0";
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n);
}

export function compactINR(n: number) {
  if (n >= 1e7) return `₹${(n / 1e7).toFixed(1).replace(/\.0$/, "")}Cr`;
  if (n >= 1e5) return `₹${(n / 1e5).toFixed(1).replace(/\.0$/, "")}L`;
  if (n >= 1e3) return `₹${(n / 1e3).toFixed(1).replace(/\.0$/, "")}K`;
  return `₹${n}`;
}

const CSV_FIELDS: (keyof Lead)[] = [
  "name", "title", "company", "email", "phone", "altPhone", "website", "address", "city",
  "event", "stage", "source", "interests", "value", "owner", "followUpCount", "lastContactedAt", "notes", "createdAt",
];

export function leadsToCSV(leads: Lead[]) {
  const esc = (v: unknown) => {
    const s = Array.isArray(v) ? v.join("; ") : v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = CSV_FIELDS.join(",");
  const rows = leads.map((l) => CSV_FIELDS.map((f) => esc(l[f])).join(","));
  return [header, ...rows].join("\n");
}


/* ─────────────── Template rendering ─────────────── */

export const TEMPLATE_VARS = [
  { key: "firstName", label: "First name" },
  { key: "name", label: "Full name" },
  { key: "company", label: "Company" },
  { key: "title", label: "Job title" },
  { key: "city", label: "City" },
  { key: "event", label: "Event" },
  { key: "eventDetails", label: "Event venue & date" },
  { key: "interests", label: "Interests" },
  { key: "pitch", label: "Smart pitch ✨" },
  { key: "senderName", label: "Your name" },
  { key: "senderPhone", label: "Your phone" },
  { key: "companyName", label: "Our company" },
  { key: "website", label: "Website" },
  { key: "brochureLink", label: "Brochure link" },
  { key: "brochureLinks", label: "Brochure PDFs (WhatsApp)" },
] as const;

/**
 * Renders `{{variable}}` and `{{variable|fallback text}}` placeholders.
 * Empty values use the fallback (or vanish), and leftover blank lines are tidied.
 */
export function renderTemplate(
  text: string,
  lead: Partial<Lead>,
  ctx: Partial<Settings & Profile>,
) {
  const first = firstName(lead.name);
  const event = lead.event ?? ctx.currentEvent ?? "";
  const values: Record<string, string> = {
    firstName: first || "there",
    name: lead.name ?? "",
    company: lead.company ?? "",
    title: lead.title ?? "",
    city: lead.city ?? "",
    event,
    eventDetails: eventDetails(event ? ctx.eventInfo?.[event] : undefined),
    interests: (lead.interests ?? []).join(", "),
    pitch: pitchFor(lead),
    senderName: ctx.senderName ?? "",
    senderPhone: ctx.senderPhone || ctx.companyPhone || "",
    companyName: ctx.companyName ?? "",
    website: ctx.website ?? "",
    brochureLink: ctx.brochureLink ?? "",
  };
  return text
    // "Dear {{firstName}} ji" — fall back to a polite salutation when the card had no name.
    .replace(/\{\{\s*firstName\s*\}\}\s+ji\b/g, first ? `${first} ji` : "Sir/Madam")
    .replace(/\{\{\s*(\w+)\s*(?:\|([^}]*))?\}\}/g, (_, key: string, fallback?: string) => {
      const v = values[key];
      // eventDetails starts with a space on purpose — don't trim it away.
      return v && v.trim() ? (key === "eventDetails" ? v : v.trim()) : (fallback ?? "").trim();
    })
    // An event named "… Event" shouldn't read "at Hyatt Regency event event".
    .replace(/\b(event)\s+event\b/gi, "$1")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
