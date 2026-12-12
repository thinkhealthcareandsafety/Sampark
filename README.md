# Sampark — Lead capture & instant follow-up (100% free)

Event lead tracker for **Think Health Care and Safety**. Scan business cards, import guest lists,
send pre-drafted follow-ups on WhatsApp or email, and track every contact through a 3-stage pipeline
(**New Lead → Contacted → Converted**).

Live: https://claude.ai/artifact/W4jqJaD7oqUCwqKi7idxNK (private until shared from its Share menu)

## No paid services

| Feature | How it stays free |
|---|---|
| Business-card reading | Tesseract OCR + QR (vCard/MECARD) decoding run **in the browser**. Engine and English model ship with the app (`public/ocr`), so no photo is uploaded and nothing third-party is called. |
| Smart suggestions | Built-in rules (`src/lib/smart.ts`) detect the lead's industry (hospital, school, society, factory…) and pick the interests, template and a tailored pitch line (`{{pitch}}`). |
| Follow-ups | Messages open pre-filled in WhatsApp (`wa.me`), Gmail or the mail app. The rep presses Send from their own account, and the lead is logged and moved to *Contacted*. |
| Hosting | Static export (`next build` → `out/`). No server, no database bill. |
| Data | On claude.ai: shared team database (live sync for everyone with edit access). Anywhere else: saved in the browser (IndexedDB), with JSON backup/restore in Preferences. |

## Run locally

```bash
npm install
npm run build      # build the app into out/
npm start          # app + Zoho Mail sender → http://localhost:3000 (phones on the same Wi-Fi: http://<this-PC-IP>:3000)
```

`npm run dev` is for development only (no email sending).

## Automatic email through Zoho Mail (no extra cost)

Follow-up emails are sent from **sales3@thinkhealth.in** over Zoho SMTP by `server/index.mjs`.

1. On the office computer, open http://localhost:3000 › **Templates** › **Connect Zoho Mail**.
2. Follow the 4 steps shown: generate an App Password in Zoho (Security › App Passwords), paste it, click **Connect**.
3. Sampark tests the login with Zoho (India and global servers) and saves it to `.env.local`. Connecting only works from the server computer itself.

- `smtp.zoho.in` is used for India-hosted accounts (mail.zoho.in). If you log in at mail.zoho.com, set `ZOHO_SMTP_HOST=smtp.zoho.com`.
- SMTP needs a Zoho Mail plan that includes IMAP/POP/SMTP access (Mail Lite and above — the Forever Free plan does not).
- Default attachments (brochures) live in `data/attachments/` and are managed under **Templates**. Zoho accepts about 20 MB per email.
- Built-in limits: 20 emails/minute and 200/hour, and bulk sends from Import go one by one with a short pause.
- Anyone who can open the app on your network can send from this mailbox. Run it only on the office network.

## Host it free elsewhere

Upload `out/` to any static host: Netlify Drop, Cloudflare Pages or GitHub Pages. Paths are relative, so it
works from a sub-folder too. On these hosts data stays on each device; use **Preferences › Backup** to move it.

`npm run bundle:artifact` builds `out-artifact/`, a copy without `_`-prefixed paths for hosts that reserve them.

## How a lead flows

1. **Capture**: scan a card (or import a list), tap Hot / Warm / Cold, and type what they asked for.
2. **Instant follow-up**: the email with brochures goes out automatically, then WhatsApp opens.
3. **Reminders**: contacted leads come back in **Today** (Hot after 2 days, Warm after 4, Cold after 10).
   Log what happened, pick when to follow up again, or mark Converted (with order value) or Lost (with reason).
4. **Results**: the dashboard shows conversion and revenue for each event.

## Tech

Next.js 16 (static export) · React 19 · Tailwind CSS 4 · tesseract.js · jsQR · SheetJS · PapaParse · sonner · lucide-react.
