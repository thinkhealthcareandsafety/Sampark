"use client";
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { Button, Modal } from "./ui";

/** In-app replacements for confirm()/prompt() — those are blocked in sandboxed pages. */

interface Ask {
  title: string;
  text?: string;
  confirmLabel?: string;
  danger?: boolean;
  input?: { placeholder?: string; initial?: string; suggestions?: string[] };
  /** Optional tick box shown under the input (its state is returned with the text). */
  check?: { label: string; hint?: string; initial?: boolean };
}

type Answer = string | boolean | null | { text: string; checked: boolean };
type Resolver = (v: Answer) => void;
const Ctx = createContext<((a: Ask) => Promise<Answer>) | null>(null);

export function DialogProvider({ children }: { children: ReactNode }) {
  const [ask, setAsk] = useState<Ask | null>(null);
  const [value, setValue] = useState("");
  const [checked, setChecked] = useState(false);
  const resolver = useRef<Resolver | null>(null);

  const open = useCallback((a: Ask) => {
    setAsk(a);
    setValue(a.input?.initial ?? "");
    setChecked(a.check?.initial ?? false);
    return new Promise<Answer>((resolve) => { resolver.current = resolve; });
  }, []);

  const close = (v: string | boolean | null) => {
    resolver.current?.(typeof v === "string" && ask?.check ? { text: v, checked } : v);
    resolver.current = null;
    setAsk(null);
  };

  return (
    <Ctx.Provider value={open}>
      {children}
      <Modal
        open={!!ask}
        onClose={() => close(ask?.input ? null : false)}
        size="sm"
        title={ask?.title}
        footer={
          <>
            <Button variant="ghost" onClick={() => close(ask?.input ? null : false)}>Cancel</Button>
            <Button variant={ask?.danger ? "danger" : "primary"} onClick={() => close(ask?.input ? value : true)}>
              {ask?.confirmLabel ?? "OK"}
            </Button>
          </>
        }
      >
        {ask?.text && <p className="text-sm text-slate-600 dark:text-slate-300">{ask.text}</p>}
        {ask?.input && (
          <form onSubmit={(e) => { e.preventDefault(); close(value); }} className={ask.text ? "mt-4" : ""}>
            <input autoFocus className="field" value={value} onChange={(e) => setValue(e.target.value)} placeholder={ask.input.placeholder} list="dlg-suggestions" />
            {ask.input.suggestions && <datalist id="dlg-suggestions">{ask.input.suggestions.map((s) => <option key={s} value={s} />)}</datalist>}
          </form>
        )}
        {ask?.check && (
          <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl border border-brand-200 bg-brand-50/60 p-3 text-sm dark:border-brand-500/30 dark:bg-brand-500/10">
            <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} className="mt-0.5 size-4 accent-brand-600" />
            <span>
              <span className="font-semibold">{ask.check.label}</span>
              {ask.check.hint && <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">{ask.check.hint}</span>}
            </span>
          </label>
        )}
      </Modal>
    </Ctx.Provider>
  );
}

export function useDialog() {
  const open = useContext(Ctx);
  if (!open) throw new Error("useDialog must be used inside <DialogProvider>");
  return {
    confirm: async (a: Omit<Ask, "input">) => (await open(a)) === true,
    prompt: async (a: Omit<Ask, "input"> & { input?: Ask["input"] }) => {
      const v = await open({ ...a, input: a.input ?? {} });
      return typeof v === "string" ? v : null;
    },
    /** Prompt with a tick box — resolves to { text, checked } or null when cancelled. */
    promptWithCheck: async (a: Omit<Ask, "input" | "check"> & { input?: Ask["input"]; check: NonNullable<Ask["check"]> }) => {
      const v = await open({ ...a, input: a.input ?? {} });
      return v && typeof v === "object" ? v : null;
    },
  };
}
