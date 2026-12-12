import type { Channel, Lead, Template } from "./types";

/**
 * Free, offline "smart" assistant: recognises the contact's industry from their
 * company / designation / notes and tailors the pitch, interests and template.
 * No AI service, no cost — just domain knowledge for Think Health Care and Safety.
 */

export interface Industry {
  id: string;
  label: string;
  match: RegExp;
  interests: string[];
  pitch: string;
}

export const INDUSTRIES: Industry[] = [
  {
    id: "healthcare",
    label: "Hospital / Clinic",
    match: /hospital|clinic|medical|health ?care|nursing|diagnostic|patholog|pharma|dental|physio|doctor|\bdr\.?\s|physician|surgeon|matron|ayurved|maternity/i,
    interests: ["AED Devices", "CPR Training", "AED Training"],
    pitch: "For hospitals and clinics, we provide certified BLS/CPR & AED training for staff, and supply AEDs and emergency kits for every floor.",
  },
  {
    id: "education",
    label: "School / College",
    match: /school|college|university|academy|institute|vidyalaya|vidyapeeth|education|campus|principal|teacher|professor|\bdean\b|kindergarten|pre-?school/i,
    interests: ["CPR Training", "First Aid Training", "First Aid Kits"],
    pitch: "For schools and colleges, we run hands-on CPR & First Aid sessions for teachers and students, and set up first aid kits and AEDs on campus.",
  },
  {
    id: "residential",
    label: "Housing society",
    match: /society|residen|apartment|housing|\bchs\b|towers|welfare association|\brwa\b|township|estate manager/i,
    interests: ["AED Devices", "CPR Training", "First Aid Kits"],
    pitch: "For housing societies, we organise CPR awareness sessions for residents and security staff, and provide AEDs and first aid kits for common areas.",
  },
  {
    id: "fitness",
    label: "Gym / Sports",
    match: /\bgym\b|fitness|sports|stadium|yoga|marathon|athlet|crossfit|swimming|turf|cricket|football/i,
    interests: ["AED Devices", "CPR Training"],
    pitch: "For gyms and sports venues, we provide AEDs and certify trainers in CPR & First Aid — vital where cardiac emergencies can happen.",
  },
  {
    id: "hospitality",
    label: "Hotel / Venue / Retail",
    match: /hotel|resort|restaurant|hospitality|banquet|\bmall\b|retail|cinema|multiplex|theatre|events?\s?(management|company)|airline|travel/i,
    interests: ["First Aid Training", "AED Devices", "First Aid Kits"],
    pitch: "For hotels, malls and venues, we train front-line staff in CPR & First Aid and install AEDs where guests gather.",
  },
  {
    id: "government",
    label: "Government / Public",
    match: /government|\bgovt\b|municipal|nagar (nigam|palika)|police|fire (brigade|station|service)|railway|airport|ministry|department of|panchayat|\barmy\b|\bnavy\b|air force|collector/i,
    interests: ["CPR Training", "First Aid Training", "Emergency Supplies"],
    pitch: "For public institutions, we deliver large-scale CPR & First Aid training programmes and supply emergency equipment.",
  },
  {
    id: "industrial",
    label: "Factory / Industrial",
    match: /industr|manufactur|factory|\bplant\b|steel|chemical|engineering works|construction|infra|logistics|warehouse|\behs\b|\bhse\b|safety (officer|manager|head)|mining|power|refinery|automotive|textile/i,
    interests: ["Safety Equipment", "First Aid Training", "AED Devices"],
    pitch: "For plants and sites, we supply safety & emergency equipment and train your teams in first aid and emergency response to meet EHS requirements.",
  },
  {
    id: "corporate",
    label: "Corporate office",
    match: /tech|software|solutions|services|consult|\bbank\b|finance|insurance|\bit\b|pvt|private limited|\bltd\b|\bllp\b|corporate|\bhr\b|human resource|admin|facilit|\bceo\b|director|manager/i,
    interests: ["Corporate Workshop", "First Aid Training", "AED Devices"],
    pitch: "For offices, we conduct engaging CPR & First Aid workshops for employees and help make your workplace AED-ready.",
  },
];

const GENERIC_PITCH =
  "We provide certified CPR, First Aid & AED training and supply AEDs, first aid kits and safety & emergency equipment.";

export function detectIndustry(lead: Partial<Lead>): Industry | null {
  const haystack = [lead.company, lead.title, lead.notes, lead.website, lead.email?.split("@")[1]].filter(Boolean).join(" · ");
  if (!haystack) return null;
  return INDUSTRIES.find((i) => i.match.test(haystack)) ?? null;
}

export function pitchFor(lead: Partial<Lead>) {
  return detectIndustry(lead)?.pitch ?? GENERIC_PITCH;
}

export function suggestInterests(lead: Partial<Lead>) {
  return detectIndustry(lead)?.interests.slice(0, 3) ?? [];
}

const PRODUCT_INTERESTS = new Set(["AED Devices", "First Aid Kits", "Safety Equipment", "Emergency Supplies"]);

/** Picks the most fitting template for a lead: products vs training vs general. */
export function bestTemplate(templates: Template[], channel: Channel, lead: Partial<Lead>): Template | undefined {
  const list = templates.filter((t) => t.channel === channel);
  const interests = lead.interests?.length ? lead.interests : suggestInterests(lead);
  const products = interests.filter((i) => PRODUCT_INTERESTS.has(i)).length;
  const training = interests.length - products;
  const want = interests.length === 0 ? "general" : products > training ? "products" : training > products ? "training" : "general";
  return (
    (want !== "general" && list.find((t) => t.purpose === want)) ||
    list.find((t) => t.isDefault) ||
    list[0]
  );
}
