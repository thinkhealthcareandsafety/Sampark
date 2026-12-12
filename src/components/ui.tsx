"use client";
import { forwardRef, useRef, useEffect, type ButtonHTMLAttributes, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Loader2, Send, Sparkles, Trophy, X, XCircle } from "lucide-react";
import { cn, initials } from "@/lib/utils";
import { STAGES, type Stage } from "@/lib/types";

/* ─────────────── Button ─────────────── */

type Variant = "primary" | "secondary" | "ghost" | "danger" | "whatsapp" | "outline";
const variants: Record<Variant, string> = {
  primary: "brand-gradient text-white shadow-[0_8px_24px_-8px_var(--brand-glow)] hover:brightness-110 hover:shadow-[0_10px_30px_-6px_var(--brand-glow)] active:brightness-95",
  secondary: "bg-white text-ink-950 hover:bg-slate-200",
  outline: "border border-white/10 bg-white/[0.04] text-slate-200 backdrop-blur hover:border-white/20 hover:bg-white/[0.08] hover:text-white",
  ghost: "text-slate-300 hover:bg-white/[0.06] hover:text-white",
  danger: "bg-red-50 text-red-600 hover:bg-red-100 dark:bg-red-500/10 dark:text-red-400 dark:hover:bg-red-500/20",
  whatsapp: "bg-[#25D366] text-white shadow-[0_6px_20px_-6px_rgb(37_211_102/0.6)] hover:brightness-105",
};
const sizes = { sm: "h-8 px-3.5 text-xs gap-1.5", md: "h-10 px-5 text-sm gap-2", lg: "h-12 px-7 text-base gap-2.5", icon: "h-9 w-9 justify-center" };

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: keyof typeof sizes;
  loading?: boolean;
}

/** Same look as <Button>, for links (e.g. wa.me / Gmail links that must open via a real <a>). */
export function buttonClass(variant: Variant = "outline", size: keyof typeof sizes = "md", disabled?: boolean) {
  return cn(
    "inline-flex shrink-0 items-center justify-center rounded-full font-semibold whitespace-nowrap transition-all duration-150 select-none focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-500/25",
    variants[variant],
    sizes[size],
    disabled && "pointer-events-none opacity-50",
  );
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "outline", size = "md", loading, className, children, disabled, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full font-semibold whitespace-nowrap transition-all duration-150 select-none disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-500/25",
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    >
      {loading && <Loader2 className="size-4 animate-spin" />}
      {children}
    </button>
  );
});

/* ─────────────── Stage visuals ─────────────── */

export const STAGE_STYLE: Record<Stage, { icon: typeof Sparkles; dot: string; chip: string; ring: string; text: string; tone: string }> = {
  new: {
    icon: Sparkles,
    dot: "bg-[var(--color-stage-new)]",
    chip: "bg-blue-50 text-blue-700 ring-blue-600/15 dark:bg-blue-500/10 dark:text-blue-300 dark:ring-blue-400/20",
    ring: "ring-[var(--color-stage-new)]",
    tone: "tone-new",
    text: "text-[var(--color-stage-new)]",
  },
  contacted: {
    icon: Send,
    dot: "bg-[var(--color-stage-contacted)]",
    chip: "bg-amber-50 text-amber-800 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-400/20",
    ring: "ring-[var(--color-stage-contacted)]",
    tone: "tone-contacted",
    text: "text-[var(--color-stage-contacted)]",
  },
  converted: {
    icon: Trophy,
    dot: "bg-[var(--color-stage-converted)]",
    chip: "bg-emerald-50 text-emerald-700 ring-emerald-600/15 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-400/20",
    ring: "ring-[var(--color-stage-converted)]",
    tone: "tone-converted",
    text: "text-[var(--color-stage-converted)]",
  },
  lost: {
    icon: XCircle,
    dot: "bg-[var(--color-stage-lost)]",
    chip: "bg-rose-50 text-rose-700 ring-rose-600/15 dark:bg-rose-500/10 dark:text-rose-300 dark:ring-rose-400/25",
    ring: "ring-[var(--color-stage-lost)]",
    tone: "tone-lost",
    text: "text-[var(--color-stage-lost)]",
  },
};

export function StageBadge({ stage, className }: { stage: Stage; className?: string }) {
  const s = STAGE_STYLE[stage];
  const Icon = s.icon;
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset", s.chip, className)}>
      <Icon className="size-3" />
      {STAGES.find((x) => x.id === stage)?.label}
    </span>
  );
}

/* ─────────────── Misc primitives ─────────────── */

const AVATAR_BG = [
  "from-pink-500 to-orange-400", "from-blue-500 to-cyan-400", "from-emerald-500 to-teal-400",
  "from-violet-500 to-fuchsia-500", "from-orange-500 to-amber-400", "from-rose-500 to-pink-400",
];

export function Avatar({ name, size = "md", src }: { name?: string; size?: "sm" | "md" | "lg"; src?: string }) {
  const hash = [...(name ?? "")].reduce((a, c) => a + c.charCodeAt(0), 0);
  const dims = { sm: "size-8 text-xs", md: "size-10 text-sm", lg: "size-14 text-lg" }[size];
  if (src) return <img src={src} alt="" className={cn(dims, "shrink-0 rounded-xl object-cover ring-1 ring-black/5")} />;
  return (
    <div className={cn(dims, "grid shrink-0 place-items-center rounded-xl bg-gradient-to-br font-bold text-white shadow-sm", AVATAR_BG[hash % AVATAR_BG.length])}>
      {initials(name)}
    </div>
  );
}

export function Badge({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300", className)}>
      {children}
    </span>
  );
}

export function Toggle({ checked, onChange, disabled, label }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-40",
        checked ? "brand-gradient" : "bg-white/15",
      )}
    >
      <span className={cn("inline-block size-5 rounded-full bg-white shadow transition-transform", checked ? "translate-x-5.5" : "translate-x-0.5")} />
    </button>
  );
}

export function EmptyState({ icon: Icon, title, text, action }: { icon: typeof Sparkles; title: string; text: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-16 text-center animate-fade-in">
      <div className="relative mb-5">
        <div className="absolute inset-0 rounded-3xl bg-brand-500/20 blur-2xl" />
        <div className="relative grid size-16 place-items-center rounded-2xl bg-gradient-to-br from-brand-500/20 to-white/[0.02] ring-1 ring-brand-500/25">
          <Icon className="size-7 text-brand-600 dark:text-brand-400" />
        </div>
      </div>
      <h3 className="font-display text-xl font-normal tracking-tight">{title}</h3>
      <p className="mt-1 max-w-sm text-sm text-slate-500 dark:text-slate-400">{text}</p>
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-7 flex flex-col gap-4 border-b border-white/[0.1] pb-6 sm:flex-row sm:items-end sm:justify-between animate-slide-up">
      <div>
        <h1 className="text-[2.2rem] leading-[1.04] font-light tracking-[-0.035em] text-slate-50 sm:text-[3.2rem]">{title}</h1>
        {subtitle && <p className="mt-2 max-w-2xl text-sm font-light text-slate-300/80">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/* ─────────────── Overlays ─────────────── */

// Page scroll lock shared by every open overlay — counted, so overlapping pop-ups can never leave the page frozen.
let scrollLocks = 0;
function lockScroll() {
  scrollLocks++;
  document.documentElement.style.overflow = "hidden";
  return () => {
    scrollLocks = Math.max(0, scrollLocks - 1);
    if (!scrollLocks) { document.documentElement.style.overflow = ""; document.body.style.overflow = ""; }
  };
}

function useEscape(open: boolean, onClose: () => void) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
    document.addEventListener("keydown", onKey);
    const unlock = lockScroll();
    return () => {
      document.removeEventListener("keydown", onKey);
      unlock();
    };
  }, [open]);
}

export function Modal({
  open, onClose, title, subtitle, children, footer, size = "md",
}: {
  open: boolean; onClose: () => void; title: ReactNode; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode; size?: "sm" | "md" | "lg" | "xl";
}) {
  useEscape(open, onClose);
  if (!open || typeof document === "undefined") return null;
  const width = { sm: "sm:max-w-md", md: "sm:max-w-xl", lg: "sm:max-w-3xl", xl: "sm:max-w-5xl" }[size];
  return createPortal(
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div className="absolute inset-0 bg-black/65 backdrop-blur-sm animate-fade-in" onClick={onClose} />
      <div className={cn("relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-ink-900 shadow-2xl ring-1 ring-white/10 animate-slide-up sm:rounded-3xl", width)}>
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.07] px-6 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-xl font-medium">{title}</h2>
            {subtitle && <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>}
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close"><X className="size-5" /></Button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-white/[0.07] bg-white/[0.02] px-6 py-3.5">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function Drawer({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  useEscape(open, onClose);
  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-40 flex justify-end">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-[2px] animate-fade-in" onClick={onClose} />
      <aside className="relative flex h-full w-full max-w-xl flex-col bg-ink-900 shadow-2xl ring-1 ring-white/10 animate-slide-in-right">
        {children}
      </aside>
    </div>,
    document.body,
  );
}

export function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn("block", className)}>
      <span className="label">{label}</span>
      {children}
    </label>
  );
}
