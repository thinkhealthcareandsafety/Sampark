import type { Profile, Settings, Template } from "./types";

export const DEFAULT_SETTINGS: Settings = {
  companyName: "Think Health Care and Safety",
  website: "https://www.buyaedindia.com/",
  brochureLink: "https://thinkhealth.zohoecommerce.in/",
  companyPhone: "+918625823328",
  currentEvent: "",
  defaultCountryCode: "91",
  events: ["Security 360"],
  eventInfo: { "Security 360": { venue: "Hyatt Regency, Pune", date: "2026-11-26" } },
  senders: [],
};

export const DEFAULT_PROFILE: Profile = { senderName: "", senderPhone: "", senderEmail: "" };

/**
 * Version stamp of the built-in templates. Stored copies of a built-in template that are
 * older than this are replaced by the current wording (see `migrateTemplates`).
 */
export const TEMPLATES_VERSION = "2026-12-11T00:00:00.000Z";

/** Built-in templates that have been retired — hidden even if a copy is still stored. */
export const RETIRED_TEMPLATE_IDS = new Set(["tpl_wa_training", "tpl_wa_products", "tpl_email_proposal"]);

export const DEFAULT_TEMPLATES: Template[] = [
  {
    id: "tpl_email_welcome",
    name: "Event follow-up",
    channel: "email",
    purpose: "general",
    isDefault: true,
    updatedAt: TEMPLATES_VERSION,
    subject: "Thank you for visiting Think Health Care and Safety at {{event|our stall}} – Catalog & CPR training details",
    body: `Dear {{firstName}} ji,

Thank you for visiting the CPR training stall of Think Health Care and Safety at {{event|our}} event{{eventDetails}}. It was a pleasure to speak with you, train you on practicing CPR and we appreciated your interest in our products, trainings and softwares.

As discussed, we are following up with our catalog and details of our CPR training programs and softwares.

Our Catalog: https://thinkhealth.zohoecommerce.in/
                    https://www.indiamart.com/think-health-care-andsafety/

Our Offerings:

Products: https://www.buyaedindia.com/
Softwares :
AED SmartX : https://app.aedsmartx.com/
Demo video link : https://youtu.be/7ABD0t-Vth4?si=korSrBTAZcrITaYL
Visitor Management System : https://stregis.gatesmartx.com/login
Demo video link : https://youtu.be/iHFfW4hEYaM?si=D76A2Z0pFw1zu0WA

CPR Trainings: Session 1 : CPR + AED Training, Duration : 3 hours
                      Session 2 : CPR + AED + First Aid Training : 6 hours
Next Steps:
Please review the catalog and let us know:

1. Which products or software are of interest to you or your organization.
2. Whether you would like CPR training, and for how many participants.
3. Your preferred timeline for the requirement.
4. Any specific needs or quantities we should prepare a quotation for.

Please note: Each CPR training batch can accommodate a maximum of 50 participants at a time. If your group is larger than 50, we will arrange multiple batches on separate sessions.

Once we hear from you, we will share a tailored quotation and schedule a call or visit at your convenience.

Thank you again for your time at the event. We look forward to working with you.

Warm regards,
{{senderName|Pranjal Nikalje}}
Think Healthcare & Safety
{{senderPhone|+918625823328}}`,
  },
  {
    id: "tpl_wa_welcome",
    name: "Event follow-up",
    channel: "whatsapp",
    purpose: "general",
    isDefault: true,
    updatedAt: TEMPLATES_VERSION,
    body: `Dear {{firstName}} ji,

Thank you for visiting the CPR training stall of *Think Health Care and Safety* at {{event|our}} event{{eventDetails}}. It was a pleasure to speak with you and train you on practicing CPR 🙏

As discussed, here are our catalog and details:

*Our Catalog:*
https://thinkhealth.zohoecommerce.in/
https://www.indiamart.com/think-health-care-andsafety/

*Products:* https://www.buyaedindia.com/

*Softwares:*
AED SmartX: https://app.aedsmartx.com/
Demo: https://youtu.be/7ABD0t-Vth4?si=korSrBTAZcrITaYL
Visitor Management System: https://stregis.gatesmartx.com/login
Demo: https://youtu.be/iHFfW4hEYaM?si=D76A2Z0pFw1zu0WA

*CPR Trainings:*
Session 1: CPR + AED Training – 3 hours
Session 2: CPR + AED + First Aid Training – 6 hours
(max. 50 participants per batch)

Please let us know which products/software interest you, whether you'd like CPR training (and for how many participants), and your preferred timeline — we'll share a tailored quotation.

Warm regards,
{{senderName|Pranjal Nikalje}}
Think Healthcare & Safety
{{senderPhone|+918625823328}}`,
  },
];

const BUILT_IN = new Map(DEFAULT_TEMPLATES.map((t) => [t.id, t]));

/**
 * Brings a stored template list up to date: retired built-ins are dropped and built-ins
 * saved before the current wording are replaced. Rep-created templates are untouched.
 */
export function migrateTemplates(stored: Template[] | null): Template[] {
  if (!stored) return DEFAULT_TEMPLATES;
  const list = stored
    .filter((t) => !RETIRED_TEMPLATE_IDS.has(t.id))
    .map((t) => {
      const builtIn = BUILT_IN.get(t.id);
      return builtIn && t.updatedAt < TEMPLATES_VERSION ? { ...builtIn, isDefault: t.isDefault || builtIn.isDefault } : t;
    });
  for (const t of DEFAULT_TEMPLATES) if (!list.some((x) => x.id === t.id) && !list.some((x) => x.channel === t.channel)) list.push(t);
  // Exactly one default per channel.
  for (const ch of ["whatsapp", "email"] as const) {
    const ofCh = list.filter((t) => t.channel === ch);
    if (ofCh.length && !ofCh.some((t) => t.isDefault)) {
      const pick = ofCh.find((t) => BUILT_IN.has(t.id)) ?? ofCh[0];
      list.splice(list.indexOf(pick), 1, { ...pick, isDefault: true });
    }
  }
  return list;
}
