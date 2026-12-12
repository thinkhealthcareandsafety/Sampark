"use client";
/** Login session for team accounts (stored on this device; sent with every API call). */
export interface User { email: string; name: string }
export interface Session { token: string; user: User }

const KEY = "sampark-session";
const apiUrl = (path: string) => new URL(`api/${path}`, typeof document !== "undefined" ? document.baseURI : "http://localhost/").href;

export function getSession(): Session | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "null") as Session | null;
    return s?.token && s.user?.email ? s : null;
  } catch { return null; }
}

function setSession(s: Session | null) {
  try { if (s) localStorage.setItem(KEY, JSON.stringify(s)); else localStorage.removeItem(KEY); } catch { /* private mode */ }
}

export const authHeader = (): Record<string, string> => {
  const s = getSession();
  return s ? { authorization: `Bearer ${s.token}` } : {};
};

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(apiUrl(path), { method: "POST", headers: { "content-type": "application/json", ...authHeader() }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  return data as T;
}

/** Whether this server uses accounts. null = no server reachable (offline / static copy). */
export async function authConfig(): Promise<{ accounts: boolean; codeRequired: boolean } | null> {
  try {
    const res = await fetch(apiUrl("auth/config"), { cache: "no-store" });
    if (!res.ok) return res.status === 404 ? { accounts: false, codeRequired: false } : null;
    return await res.json();
  } catch { return null; }
}

export async function login(email: string, password: string) {
  const s = await post<Session>("auth/login", { email, password });
  setSession(s);
  return s;
}

export async function signup(name: string, email: string, password: string, code: string) {
  const s = await post<Session>("auth/signup", { name, email, password, code });
  setSession(s);
  return s;
}

export const changePassword = (current: string, password: string) => post<{ ok: true }>("auth/password", { current, password });

export function logout() {
  setSession(null);
  window.dispatchEvent(new Event("sampark-auth"));
}

/** Called when the server says the login expired. */
export function sessionExpired() {
  if (!getSession()) return;
  setSession(null);
  window.dispatchEvent(new Event("sampark-auth"));
}
