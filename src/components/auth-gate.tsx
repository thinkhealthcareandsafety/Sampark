"use client";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Eye, EyeOff, HeartPulse, Loader2, LogIn, UserPlus } from "lucide-react";
import { authConfig, getSession, login, signup, type User } from "@/lib/auth";
import { mailStatus } from "@/lib/mailer";
import { FlowField } from "./flow-field";
import { LogoCube } from "./logo-cube";
import { Button } from "./ui";
import { cn } from "@/lib/utils";

type Gate = { state: "checking" } | { state: "login"; codeRequired: boolean } | { state: "app"; account: User | null };

/**
 * Shows the login screen when the server uses team accounts. Logged-in devices open straight
 * into the app (even offline — changes back up when the connection returns).
 * No server (static copy) or no accounts set up → the app runs on this device only.
 */
export function AuthGate({ children }: { children: (account: User | null) => ReactNode }) {
  const [gate, setGate] = useState<Gate>({ state: "checking" });

  const check = useCallback(async () => {
    const session = getSession();
    const cfg = await authConfig();
    if (!cfg) return setGate({ state: "app", account: session?.user ?? null });
    if (!cfg.accounts) return setGate({ state: "app", account: null });
    setGate(session ? { state: "app", account: session.user } : { state: "login", codeRequired: cfg.codeRequired });
  }, []);

  useEffect(() => {
    check();
    window.addEventListener("sampark-auth", check);
    return () => window.removeEventListener("sampark-auth", check);
  }, [check]);

  if (gate.state === "checking") {
    return <div className="grid min-h-dvh place-items-center text-slate-400"><Loader2 className="size-6 animate-spin" /></div>;
  }
  if (gate.state === "login") {
    return <LoginScreen codeRequired={gate.codeRequired} onDone={(u) => { mailStatus({ refresh: true }); setGate({ state: "app", account: u }); }} />;
  }
  return <>{children(gate.account)}</>;
}

function LoginScreen({ codeRequired, onDone }: { codeRequired: boolean; onDone: (u: User) => void }) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async () => {
    setBusy(true); setError("");
    try {
      const s = mode === "login" ? await login(email, password) : await signup(name, email, password, code);
      onDone(s.user);
    } catch (e) {
      setError((e as Error).message);
    } finally { setBusy(false); }
  };

  return (
    <div className="relative grid min-h-dvh place-items-center overflow-hidden px-4 py-10">
      <FlowField />
      <div className="relative w-full max-w-md">
        <div className="mb-8 flex items-center gap-3">
          <div className="brand-gradient grid size-11 place-items-center rounded-2xl text-white shadow-[0_0_30px_var(--brand-glow)]"><HeartPulse className="size-6" /></div>
          <div>
            <div className="text-xl font-semibold tracking-tight">Sampark</div>
            <div className="text-[10px] font-semibold tracking-[0.18em] text-slate-400 uppercase">Think Health Care &amp; Safety</div>
          </div>
          <LogoCube size={44} className="relative ml-auto hidden sm:block" />
        </div>

        <div className="surface rounded-[22px] border border-white/10 p-6 shadow-2xl sm:p-7">
          <h1 className="text-[2rem] leading-tight font-light">{mode === "login" ? "Welcome back" : "Create your account"}</h1>
          <p className="mt-1 text-sm text-slate-400">{mode === "login" ? "Log in to see your leads on any device." : "Your leads are backed up and synced to every device you log in on."}</p>

          <div className="mt-5 grid grid-cols-2 gap-1 rounded-2xl border border-white/[0.08] bg-black/40 p-1">
            {(["login", "signup"] as const).map((m) => (
              <button key={m} type="button" onClick={() => { setMode(m); setError(""); }} className={cn("rounded-xl py-2 text-sm font-semibold transition", mode === m ? "brand-gradient text-white shadow" : "text-slate-400 hover:text-slate-200")}>
                {m === "login" ? "Log in" : "New account"}
              </button>
            ))}
          </div>

          <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="mt-5 space-y-3">
            {mode === "signup" && (
              <label className="block"><span className="label">Your name</span>
                <input className="field" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" placeholder="e.g. Pranjal Patil" required />
              </label>
            )}
            <label className="block"><span className="label">Email</span>
              <input className="field" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="you@thinkhealth.in" required />
            </label>
            <label className="block"><span className="label">Password</span>
              <span className="relative block">
                <input className="field pr-10" type={show ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === "login" ? "current-password" : "new-password"} placeholder={mode === "signup" ? "At least 6 characters" : ""} required minLength={mode === "signup" ? 6 : undefined} />
                <button type="button" onClick={() => setShow((v) => !v)} className="absolute top-1/2 right-2 grid size-7 -translate-y-1/2 place-items-center rounded-lg text-slate-400 hover:text-white" aria-label={show ? "Hide password" : "Show password"}>{show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button>
              </span>
            </label>
            {mode === "signup" && codeRequired && (
              <label className="block"><span className="label">Team access code</span>
                <input className="field font-mono" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" placeholder="From your admin" required />
              </label>
            )}
            {error && <p className="rounded-xl bg-rose-500/10 px-3 py-2 text-sm text-rose-300 ring-1 ring-rose-500/20">{error}</p>}
            <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy}>
              {mode === "login" ? <><LogIn className="size-4" /> Log in</> : <><UserPlus className="size-4" /> Create account</>}
            </Button>
          </form>
          {mode === "login" && <p className="mt-4 text-center text-xs text-slate-500">Forgot your password? Ask your admin to reset it.</p>}
        </div>
      </div>
    </div>
  );
}
