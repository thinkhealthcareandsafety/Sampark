"use client";
import Papa from "papaparse";
import type { LeadInput } from "./types";

export type FieldKey =
  | "name" | "firstName" | "lastName" | "title" | "company" | "email" | "phone" | "altPhone"
  | "website" | "address" | "city" | "notes" | "event";

export const IMPORT_FIELDS: { key: FieldKey; label: string }[] = [
  { key: "name", label: "Full name" },
  { key: "firstName", label: "First name" },
  { key: "lastName", label: "Last name" },
  { key: "company", label: "Company" },
  { key: "title", label: "Designation" },
  { key: "phone", label: "Phone / Mobile" },
  { key: "altPhone", label: "Alt. phone" },
  { key: "email", label: "Email" },
  { key: "city", label: "City" },
  { key: "address", label: "Address" },
  { key: "website", label: "Website" },
  { key: "event", label: "Event" },
  { key: "notes", label: "Notes" },
];

const SYNONYMS: Record<FieldKey, RegExp> = {
  name: /^(full\s*)?name$|^(guest|contact|attendee|participant|delegate|visitor|customer|client|person)(\s*name)?$/i,
  firstName: /^(first|given|f)[\s_-]*name$|^fname$/i,
  lastName: /^(last|sur|family|l)[\s_-]*name$|^lname$|^surname$/i,
  title: /designation|title|position|role|job/i,
  company: /company|organi[sz]ation|org$|firm|business|institution|employer|school|hospital|college/i,
  email: /e-?mail|mail\s*id/i,
  phone: /^(phone|mobile|mob|cell|contact|whats\s*app|tel)(\s*(no\.?|number|#))?$|mobile|phone|whatsapp/i,
  altPhone: /alt|alternate|secondary|landline|office\s*(phone|no)/i,
  website: /web(site)?|url|domain/i,
  address: /address|street|location/i,
  city: /city|town|district/i,
  notes: /note|remark|comment|requirement|interest|message|query/i,
  event: /event|expo|exhibition|conference|camp/i,
};

/** Map each column index to the best-matching field (or null). Order matters: specific first. */
export function autoMap(headers: string[]): (FieldKey | null)[] {
  const used = new Set<FieldKey>();
  const order: FieldKey[] = ["email", "firstName", "lastName", "altPhone", "phone", "company", "title", "website", "city", "address", "event", "notes", "name"];
  const result: (FieldKey | null)[] = headers.map(() => null);
  for (const field of order) {
    const idx = headers.findIndex((h, i) => result[i] === null && SYNONYMS[field].test(h.trim()));
    if (idx >= 0 && !used.has(field)) {
      result[idx] = field;
      used.add(field);
    }
  }
  return result;
}

/** Guess field from cell contents when the header gave nothing (header-less sheets). */
export function sniffColumn(values: string[]): FieldKey | null {
  const sample = values.filter(Boolean).slice(0, 20);
  if (!sample.length) return null;
  const ratio = (re: RegExp) => sample.filter((v) => re.test(v)).length / sample.length;
  if (ratio(/^[^\s@]+@[^\s@]+\.[^\s@]+$/) > 0.6) return "email";
  if (ratio(/^[+\d][\d\s()-]{7,}$/) > 0.6) return "phone";
  if (ratio(/^(https?:\/\/|www\.)/i) > 0.6) return "website";
  return null;
}

export interface ParsedSheet {
  headers: string[];
  rows: string[][];
  mapping: (FieldKey | null)[];
}

function finalize(matrix: string[][]): ParsedSheet {
  const rows = matrix
    .map((r) => r.map((c) => (c == null ? "" : String(c).trim())))
    .filter((r) => r.some((c) => c));
  if (!rows.length) return { headers: [], rows: [], mapping: [] };

  const width = Math.max(...rows.map((r) => r.length));
  const norm = rows.map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ""));
  let headers = norm[0];
  let body = norm.slice(1);
  let mapping = autoMap(headers);

  // No recognisable header → treat first row as data.
  if (mapping.every((m) => m === null)) {
    body = norm;
    headers = headers.map((_, i) => `Column ${i + 1}`);
    mapping = headers.map((_, i) => sniffColumn(body.map((r) => r[i])));
    const firstText = mapping.findIndex((m, i) => m === null && body.some((r) => /[a-z]/i.test(r[i])));
    if (firstText >= 0) mapping[firstText] = "name";
  } else {
    // Fill gaps by sniffing content.
    mapping = mapping.map((m, i) => m ?? (() => {
      const s = sniffColumn(body.map((r) => r[i]));
      return s && !mapping.includes(s) ? s : null;
    })());
  }
  return { headers, rows: body, mapping };
}

export async function parseFile(file: File): Promise<ParsedSheet> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".vcf") || file.type === "text/vcard" || file.type === "text/x-vcard") {
    return vcardsToSheet(parseVCards(await file.text()));
  }
  if (name.endsWith(".csv") || name.endsWith(".tsv") || name.endsWith(".txt") || file.type.startsWith("text/")) {
    return parseText(await file.text());
  }
  // Excel / ODS via SheetJS (loaded on demand to keep the bundle small)
  const XLSX = await import("xlsx");
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
  // Use the sheet with the most rows.
  let best: string[][] = [];
  for (const sn of wb.SheetNames) {
    const m = XLSX.utils.sheet_to_json<string[]>(wb.Sheets[sn], { header: 1, raw: false, defval: "" });
    if (m.length > best.length) best = m;
  }
  return finalize(best);
}

export function parseText(text: string): ParsedSheet {
  if (/BEGIN:VCARD/i.test(text)) return vcardsToSheet(parseVCards(text));
  const res = Papa.parse<string[]>(text.trim(), { skipEmptyLines: true });
  return finalize(res.data);
}

/* ─────────────── vCard ─────────────── */

export function parseVCards(text: string): LeadInput[] {
  const unfolded = text.replace(/\r?\n[ \t]/g, "");
  const cards = unfolded.split(/BEGIN:VCARD/i).slice(1);
  return cards.map((card) => {
    const lead: LeadInput = {};
    const phones: string[] = [];
    for (const line of card.split(/\r?\n/)) {
      const m = /^([^:;]+)((?:;[^:]*)?):(.*)$/.exec(line.trim());
      if (!m) continue;
      const key = m[1].toUpperCase().replace(/^ITEM\d+\./, "");
      const val = m[3].replace(/\\n/gi, " ").replace(/\\,/g, ",").replace(/\\;/g, ";").trim();
      if (key === "FN") lead.name = val;
      else if (key === "N" && !lead.name) {
        const [last, first] = val.split(";");
        lead.name = [first, last].filter(Boolean).join(" ").trim();
      } else if (key === "ORG") lead.company = val.split(";")[0];
      else if (key === "TITLE") lead.title = val;
      else if (key === "EMAIL" && !lead.email) lead.email = val;
      else if (key === "TEL") phones.push(val);
      else if (key === "URL" && !lead.website) lead.website = val;
      else if (key === "ADR") {
        const parts = val.split(";").filter(Boolean);
        lead.address = parts.join(", ");
        lead.city = val.split(";")[3] || undefined;
      } else if (key === "NOTE") lead.notes = val;
    }
    lead.phone = phones[0];
    lead.altPhone = phones[1];
    return lead;
  });
}

function vcardsToSheet(leads: LeadInput[]): ParsedSheet {
  const keys: FieldKey[] = ["name", "company", "title", "phone", "altPhone", "email", "website", "address", "city", "notes"];
  return {
    headers: keys.map((k) => IMPORT_FIELDS.find((f) => f.key === k)!.label),
    rows: leads.map((l) => keys.map((k) => String((l as Record<string, unknown>)[k] ?? ""))),
    mapping: keys,
  };
}

/* ─────────────── Mapping → LeadInput ─────────────── */

export function rowsToLeads(sheet: ParsedSheet, mapping: (FieldKey | null)[]): LeadInput[] {
  return sheet.rows.map((row) => {
    const lead: LeadInput & { firstName?: string; lastName?: string } = {};
    mapping.forEach((field, i) => {
      const v = row[i]?.trim();
      if (!field || !v) return;
      const rec = lead as Record<string, string>;
      // Multiple columns mapped to notes/address → join.
      rec[field] = rec[field] && (field === "notes" || field === "address") ? `${rec[field]}, ${v}` : rec[field] || v;
    });
    if (!lead.name && (lead.firstName || lead.lastName)) {
      lead.name = [lead.firstName, lead.lastName].filter(Boolean).join(" ");
    }
    delete lead.firstName;
    delete lead.lastName;
    // Excel often turns phone numbers into 9.87654321E9 or strips '+'.
    if (lead.phone && /e\+?\d+$/i.test(lead.phone)) lead.phone = Number(lead.phone).toFixed(0);
    return lead;
  });
}
