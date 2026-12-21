export type Stage = "new" | "contacted" | "converted" | "lost";
export type Channel = "whatsapp" | "email";
export type LeadSource = "card" | "import" | "manual";
/** How interested the contact seemed at the stall — sets priority and reminder spacing. */
export type Temperature = "hot" | "warm" | "cold";

export const TEMPERATURES: { id: Temperature; label: string; emoji: string; hint: string; days: number }[] = [
  { id: "hot", label: "Hot", emoji: "🔥", hint: "Ready to buy — remind in 2 days", days: 2 },
  { id: "warm", label: "Warm", emoji: "🙂", hint: "Interested — remind in 4 days", days: 4 },
  { id: "cold", label: "Cold", emoji: "❄️", hint: "Just browsing — remind in 10 days", days: 10 },
];

export const STAGES: { id: Stage; label: string; hint: string }[] = [
  { id: "new", label: "New Lead", hint: "Captured, awaiting follow-up" },
  { id: "contacted", label: "Contacted", hint: "Follow-up sent, in conversation" },
  { id: "converted", label: "Converted", hint: "Became a customer" },
  { id: "lost", label: "Lost", hint: "Not interested / went elsewhere" },
];

/** The three pipeline columns. New leads wait in the Follow-ups queue until first contact. */
export const BOARD_STAGES: Stage[] = ["contacted", "converted", "lost"];

/** Win-back gaps for lost leads, in months: 1st after 1 month, 2nd 2 months later, final 3 months after that. */
export const WIN_BACK_GAPS = [1, 2, 3] as const;

export const INTERESTS = [
  "CPR Training",
  "First Aid Training",
  "AED Training",
  "AED Devices",
  "First Aid Kits",
  "Safety Equipment",
  "Emergency Supplies",
  "Fire Safety",
  "Corporate Workshop",
] as const;

export interface Activity {
  id: string;
  type: "created" | "followup" | "stage" | "note";
  channel?: Channel;
  text: string;
  at: string;
  auto?: boolean;
}

export interface Lead {
  id: string;
  name: string;
  title?: string;
  company?: string;
  email?: string;
  phone?: string;
  altPhone?: string;
  website?: string;
  address?: string;
  city?: string;
  notes?: string;
  event?: string;
  source: LeadSource;
  stage: Stage;
  interests: string[];
  value?: number;
  owner?: string;
  hasCardImage?: boolean;
  temperature?: Temperature;
  /** Date (YYYY-MM-DD) the next reminder is due. Set automatically after each follow-up. */
  nextFollowUpAt?: string;
  /**
   * Win-back plan for lost leads: how many of the 3 spaced follow-ups (after 1, then 2,
   * then 3 more months) are done. Undefined = no plan; 3 = plan finished.
   */
  winBackStep?: number;
  followUpCount: number;
  lastContactedAt?: string;
  createdAt: string;
  updatedAt: string;
  activities: Activity[];
}

/** Fields a user/import/scan can supply when creating a lead. */
export type LeadInput = Partial<
  Pick<
    Lead,
    | "name"
    | "title"
    | "company"
    | "email"
    | "phone"
    | "altPhone"
    | "website"
    | "address"
    | "city"
    | "notes"
    | "event"
    | "interests"
    | "value"
    | "owner"
    | "stage"
    | "temperature"
    | "nextFollowUpAt"
  >
> & { source?: LeadSource; cardImage?: string };

export type TemplatePurpose = "general" | "training" | "products";

export interface Template {
  id: string;
  name: string;
  channel: Channel;
  purpose?: TemplatePurpose;
  subject?: string;
  body: string;
  isDefault: boolean;
  updatedAt: string;
}

/** Shared company settings (synced to the team in cloud mode). */
export interface Settings {
  companyName: string;
  website: string;
  brochureLink: string;
  companyPhone: string;
  currentEvent: string;
  defaultCountryCode: string;
  events: string[];
  /** Venue / date per event name, used by {{eventDetails}} in messages. */
  eventInfo: Record<string, EventInfo>;
  /** Team members who send WhatsApp messages, each from their own number. */
  senders: WaSender[];
}

export interface WaSender {
  id: string;
  name: string;
  phone: string;
}

export interface EventInfo {
  venue?: string;
  /** ISO date, YYYY-MM-DD */
  date?: string;
}

/** Per-person details, kept on each rep's own device. */
export interface Profile {
  senderName: string;
  senderPhone: string;
  senderEmail: string;
}

export interface ScannedContact {
  name: string;
  title: string;
  company: string;
  emails: string[];
  phones: string[];
  website: string;
  address: string;
  city: string;
  notes: string;
  /** Raw text lines found on the card (for tap-to-fill corrections). */
  lines: string[];
  /** How the details were read. */
  method: "qr" | "ocr";
}
