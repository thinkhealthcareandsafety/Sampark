"use client";
import { createContext, useCallback, useContext, useEffect, useState, type AnchorHTMLAttributes, type ReactNode } from "react";

/**
 * Tiny hash router (#scan, #pipeline …). Works on every free static host and inside
 * sandboxed pages where path-based routing isn't available.
 */
export const VIEWS = ["dashboard", "scan", "import", "pipeline", "leads", "followups", "templates", "preferences"] as const;
export type View = (typeof VIEWS)[number];

interface RouterState {
  view: View;
  /** One-shot parameters passed with navigation (e.g. a filter). */
  params: Record<string, string>;
  go: (view: View, params?: Record<string, string>) => void;
}

const Ctx = createContext<RouterState | null>(null);

function readHash(): View {
  if (typeof window === "undefined") return "dashboard";
  const h = window.location.hash.replace(/^#/, "");
  return (VIEWS as readonly string[]).includes(h) ? (h as View) : "dashboard";
}

export function RouterProvider({ children }: { children: ReactNode }) {
  const [view, setView] = useState<View>("dashboard");
  const [params, setParams] = useState<Record<string, string>>({});

  useEffect(() => {
    setView(readHash());
    const onHash = () => {
      setView(readHash());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const go = useCallback((v: View, p: Record<string, string> = {}) => {
    setParams(p);
    if (readHash() === v) setView(v);
    else window.location.hash = v === "dashboard" ? "dashboard" : v;
  }, []);

  return <Ctx.Provider value={{ view, params, go }}>{children}</Ctx.Provider>;
}

export function useRouter() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useRouter must be used inside <RouterProvider>");
  return ctx;
}

/** `<NavLink to="scan">` — a plain hash link (keeps middle-click / long-press behaviour). */
export function NavLink({ to, params, onClick, ...props }: { to: View; params?: Record<string, string> } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  const { go } = useRouter();
  return (
    <a
      href={`#${to}`}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented || e.metaKey || e.ctrlKey) return;
        e.preventDefault();
        go(to, params);
      }}
      {...props}
    />
  );
}
