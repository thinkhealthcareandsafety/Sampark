/**
 * Talks to the local Sampark server (server/index.mjs), which sends email through the
 * company's Zoho Mail account. When the app is opened some other way (static host,
 * claude.ai), the server isn't there and `mailStatus()` resolves to null — the UI then
 * falls back to Gmail / mail-app links.
 */
import { authHeader, getSession, sessionExpired } from "./auth";

export interface Attachment {
  name: string;
  size: number;
  /** Public share link (Drive / WorkDrive) used in WhatsApp messages. */
  link?: string;
}
export interface MailStatus {
  configured: boolean;
  from: string;
  fromName: string;
  host: string;
  attachments: Attachment[];
  check?: { ok: boolean; error?: string };
  /** True when opened on the computer running the server (only there can Zoho be connected). */
  canSetup?: boolean;
  /** Hosted (online) copy: brochures and the Zoho login can't be changed from the app. */
  readOnly?: boolean;
}

const api = (path: string) => new URL(`api/${path}`, typeof document !== "undefined" ? document.baseURI : "http://localhost/").href;

/* Team access code: the online copy asks for it once per device, so strangers who find
   the link can't send email from the company account. The office server doesn't need it. */
const KEY_STORE = "sampark-access-code";
const getKey = () => { try { return localStorage.getItem(KEY_STORE) ?? ""; } catch { return ""; } };
let keyPrompt: Promise<boolean> | null = null;
function askForKey(wrong: boolean): Promise<boolean> {
  keyPrompt ??= Promise.resolve().then(() => {
    const code = window.prompt(wrong ? "That access code didn't work. Enter the Sampark team access code:" : "Enter the Sampark team access code (ask your admin). You only need to do this once on this device.");
    keyPrompt = null;
    if (!code?.trim()) return false;
    try { localStorage.setItem(KEY_STORE, code.trim()); } catch { /* private mode */ }
    return true;
  });
  return keyPrompt;
}

async function call<T>(path: string, init?: RequestInit, attempt = 0): Promise<T> {
  const key = getKey();
  const res = await fetch(api(path), { ...init, headers: { "content-type": "application/json", ...(key ? { "x-sampark-key": key } : {}), ...authHeader(), ...(init?.headers ?? {}) } });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && (data as { needLogin?: boolean }).needLogin) sessionExpired();
  if (res.status === 401 && (data as { needKey?: boolean }).needKey && attempt < 3 && typeof window !== "undefined") {
    if (await askForKey(!!key)) return call<T>(path, init, attempt + 1);
  }
  if (!res.ok) throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  return data as T;
}

let statusPromise: Promise<MailStatus | null> | null = null;
const listeners = new Set<(s: MailStatus | null) => void>();

/** Cached server status. `refresh` forces a new request; `check` also tests the Zoho login. */
export function mailStatus(opts: { refresh?: boolean; check?: boolean } = {}): Promise<MailStatus | null> {
  if (!statusPromise || opts.refresh || opts.check) {
    statusPromise = call<MailStatus>(`mail/status${opts.check ? "?check=1" : ""}`)
      .catch(() => null)
      .then((s) => { listeners.forEach((l) => l(s)); return s; });
  }
  return statusPromise;
}

export function onMailStatus(fn: (s: MailStatus | null) => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

const toBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(new Error(`Could not read ${file.name}`));
    r.readAsDataURL(file);
  });

export async function uploadAttachment(file: File) {
  if (file.size > 15 * 1024 * 1024) throw new Error(`${file.name} is larger than 15 MB`);
  const res = await call<{ attachments: Attachment[] }>("attachments", { method: "POST", body: JSON.stringify({ name: file.name, data: await toBase64(file) }) });
  mailStatus({ refresh: true });
  return res.attachments;
}

export async function deleteAttachment(name: string) {
  const res = await call<{ attachments: Attachment[] }>(`attachments?name=${encodeURIComponent(name)}`, { method: "DELETE" });
  mailStatus({ refresh: true });
  return res.attachments;
}

export const attachmentUrl = (name: string) => {
  const key = getKey();
  const token = getSession()?.token;
  return api(`attachments/file?name=${encodeURIComponent(name)}${key ? `&key=${encodeURIComponent(key)}` : ""}${token ? `&token=${encodeURIComponent(token)}` : ""}`);
};

export interface SendMailInput {
  to: string;
  subject: string;
  text: string;
  /** Names of default attachments to include; omit for all of them. */
  attachments?: string[];
  /** Files added just for this email. */
  extra?: File[];
}

export async function sendMail(input: SendMailInput) {
  const extra = await Promise.all((input.extra ?? []).map(async (f) => ({ name: f.name, data: await toBase64(f) })));
  return call<{ ok: true; messageId: string; attachments: number }>("mail/send", {
    method: "POST",
    body: JSON.stringify({ to: input.to, subject: input.subject, text: input.text, attachments: input.attachments, extra }),
  });
}

export const formatSize = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Tests the Zoho login and, if it works, saves it on the server. */
export async function connectZoho(user: string, pass: string) {
  const res = await call<{ ok: true; from: string; host: string }>("mail/setup", { method: "POST", body: JSON.stringify({ user, pass }) });
  await mailStatus({ refresh: true });
  return res;
}

export async function disconnectZoho() {
  await call("mail/setup", { method: "DELETE" });
  await mailStatus({ refresh: true });
}

export async function setAttachmentLink(name: string, link: string) {
  const res = await call<{ attachments: Attachment[] }>("attachments/link", { method: "PUT", body: JSON.stringify({ name, link }) });
  mailStatus({ refresh: true });
  return res.attachments;
}

/** Display name for a brochure file: "THCatalogue final.pdf" → "THCatalogue final". */
export const brochureTitle = (name: string) => name.replace(/\.[a-z0-9]+$/i, "").replace(/[_-]+/g, " ").trim();

/** WhatsApp block listing the brochure download links ("" when none are set). */
export function brochureBlock(attachments: Attachment[]) {
  const withLinks = attachments.filter((a) => a.link);
  if (!withLinks.length) return "";
  return ["*Brochures (PDF):*", ...withLinks.map((a) => `📄 ${brochureTitle(a.name)}: ${a.link}`)].join("\n");
}

/** Puts the brochure block where the template asks ({{brochureLinks}}), else just before the sign-off. */
export function withBrochures(text: string, block: string) {
  if (text.includes("{{brochureLinks}}")) return text.replace(/\{\{brochureLinks\}\}/g, block);
  if (!block) return text;
  const i = text.search(/\n(warm regards|regards|best regards|thanks|thank you|sincerely)[,!]?\s*\n/i);
  return i >= 0 ? `${text.slice(0, i)}\n\n${block}\n${text.slice(i)}` : `${text}\n\n${block}`;
}

/** Downloads the default attachments as File objects (for the device share sheet). */
export async function attachmentFiles(names: string[]) {
  return Promise.all(names.map(async (name) => {
    const res = await fetch(attachmentUrl(name));
    if (!res.ok) throw new Error(`Could not load ${name}`);
    const blob = await res.blob();
    return new File([blob], name, { type: blob.type || "application/pdf" });
  }));
}
