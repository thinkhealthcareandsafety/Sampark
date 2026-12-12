"use client";
import { claudeRuntime } from "./storage";

/**
 * Saves a generated file. Uses the claude.ai downloads capability when the app runs as an
 * artifact, and a normal browser download everywhere else. Returns false when the viewer's
 * environment refuses — callers then offer "Copy" instead.
 */
export async function saveFile(filename: string, content: string, mime = "text/csv;charset=utf-8"): Promise<boolean> {
  const runtime = claudeRuntime();
  if (runtime) {
    try {
      const downloads = (await runtime.use("downloads")) as { save(o: { filename: string; data: string | Blob }): Promise<unknown> } | null;
      if (downloads) {
        await downloads.save({ filename, data: new Blob(["﻿" + content], { type: mime }) });
        return true;
      }
    } catch {
      return false;
    }
    return false;
  }
  try {
    const url = URL.createObjectURL(new Blob(["﻿" + content], { type: mime }));
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    return true;
  } catch {
    return false;
  }
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
