/**
 * Hand-off for card photos picked outside the Scan page (the "Scan card" button in the
 * header). The files wait here until the Scan page mounts and takes them.
 */
let pending: File[] = [];
const listeners = new Set<() => void>();

export function pushCardFiles(files: File[]) {
  if (!files.length) return;
  pending = [...pending, ...files];
  listeners.forEach((l) => l());
}

export function takeCardFiles(): File[] {
  const out = pending;
  pending = [];
  return out;
}

export function onCardFiles(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
