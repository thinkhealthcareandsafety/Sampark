// Accent theme, saved per device. The pre-paint script in layout.tsx applies it before first paint.
// The app itself is always dark.

export type AccentTheme = "ember" | "electric" | "aurora" | "sunset" | "violet";

export const ACCENT_THEMES: { id: AccentTheme; name: string; note: string; swatch: [string, string, string]; bg: string }[] = [
  { id: "ember", name: "Canyon", note: "Burnt orange · default", swatch: ["#7a1a06", "#e8551b", "#ff8a45"], bg: "#0a0403" },
  { id: "electric", name: "Electric", note: "Electric blue → cyan", swatch: ["#2f5bff", "#2f9bff", "#2fd5ff"], bg: "#05080f" },
  { id: "aurora", name: "Aurora", note: "Emerald → teal", swatch: ["#0fbf7f", "#13b5a6", "#7bd88f"], bg: "#050b09" },
  { id: "sunset", name: "Sunset", note: "Flame → amber", swatch: ["#ff4d1a", "#ff7a1a", "#ffad33"], bg: "#0d0805" },
  { id: "violet", name: "Neon Violet", note: "Violet → magenta", swatch: ["#7a2ff5", "#c026d3", "#ff4fa3"], bg: "#09060f" },
];

const KEY = "sampark-accent";
const EVENT = "sampark-appearance";

export function getAccent(): AccentTheme {
  try {
    const c = localStorage.getItem(KEY) as AccentTheme | null;
    return c && ACCENT_THEMES.some((t) => t.id === c) ? c : "ember";
  } catch {
    return "ember";
  }
}

export function setAccent(id: AccentTheme) {
  const root = document.documentElement;
  if (id === "ember") delete root.dataset.theme;
  else root.dataset.theme = id;
  try { localStorage.setItem(KEY, id); } catch {}
  window.dispatchEvent(new Event(EVENT));
}

export function onAppearanceChange(fn: () => void) {
  window.addEventListener(EVENT, fn);
  return () => window.removeEventListener(EVENT, fn);
}
