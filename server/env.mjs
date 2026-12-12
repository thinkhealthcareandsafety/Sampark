// Loads .env.local / .env (local server only). Imported before core.mjs so the
// SMTP settings it reads at start-up are already in process.env.
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL(".", import.meta.url)), "..");
for (const f of [".env.local", ".env"]) {
  try { process.loadEnvFile(join(ROOT, f)); } catch { /* file is optional */ }
}
