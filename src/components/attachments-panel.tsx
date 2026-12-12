"use client";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, CircleAlert, ExternalLink, Eye, EyeOff, FileText, KeyRound, Loader2, Paperclip, PlugZap, Trash2, Unplug, Upload } from "lucide-react";
import { attachmentUrl, connectZoho, setAttachmentLink, deleteAttachment, disconnectZoho, formatSize, mailStatus, uploadAttachment, type MailStatus } from "@/lib/mailer";
import { useDialog } from "./dialogs";
import { Button } from "./ui";
import { useMailStatus } from "./use-mailer";

/** Public share link for one brochure (used inside WhatsApp messages). */
function LinkField({ name, link }: { name: string; link?: string }) {
  const [value, setValue] = useState(link ?? "");
  useEffect(() => setValue(link ?? ""), [link]);
  const save = async () => {
    if (value.trim() === (link ?? "")) return;
    try {
      await setAttachmentLink(name, value.trim());
      toast.success(value.trim() ? "WhatsApp link saved" : "WhatsApp link removed", { description: name });
    } catch (e) {
      toast.error("Link not saved", { description: (e as Error).message });
    }
  };
  return (
    <div className="mt-1.5 flex items-center gap-2 pl-8">
      <span className="shrink-0 text-[11px] font-semibold text-[#128C7E] dark:text-[#25D366]">WhatsApp link</span>
      <input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
        placeholder="Paste a public share link (Zoho WorkDrive / Google Drive)"
        aria-label={`WhatsApp link for ${name}`}
        className="field py-1.5 text-xs"
      />
      {link && <CheckCircle2 className="size-4 shrink-0 text-emerald-600" aria-label="Link saved" />}
    </div>
  );
}

/** Step-by-step Zoho connection: generate an app password, paste it, done. */
function ZohoConnect({ status }: { status: MailStatus }) {
  const [user, setUser] = useState(status.from || "sales3@thinkhealth.in");
  const [pass, setPass] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const connect = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await connectZoho(user, pass);
      setPass("");
      toast.success("Zoho Mail connected 🎉", { description: `Follow-up emails now go out from ${r.from}` });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const steps = [
    <>Open <a className="font-semibold text-brand-600 underline" href="https://accounts.zoho.in/home#security/app_password" target="_blank" rel="noopener noreferrer">Zoho Accounts › Security › App Passwords</a> and sign in as <b>{user}</b>. <span className="text-slate-500">(Or in Zoho Mail: your photo, top right › My Account › Security › App Passwords.)</span></>,
    <>Click <b>Generate New Password</b>, name it <b>Sampark</b>, and click <b>Generate</b>.</>,
    <>Copy the password Zoho shows. It is shown only once, and spaces don&apos;t matter.</>,
    <>Paste it below and click <b>Connect</b>. Sampark checks it with Zoho before saving.</>,
  ];

  return (
    <div className="tone-card tone-amber mt-4 rounded-2xl p-4">
      <div className="flex items-center gap-2 font-semibold text-amber-900 dark:text-amber-200"><KeyRound className="size-4" /> Connect Zoho Mail: about 2 minutes, one time</div>
      <ol className="mt-3 space-y-2 text-sm">
        {steps.map((st, i) => (
          <li key={i} className="flex gap-2.5">
            <span className="grid size-5 shrink-0 place-items-center rounded-full bg-amber-500 text-[11px] font-bold text-white">{i + 1}</span>
            <span>{st}</span>
          </li>
        ))}
      </ol>
      {status.canSetup ? (
        <form onSubmit={(e) => { e.preventDefault(); connect(); }} className="mt-4 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <input className="field" type="email" value={user} onChange={(e) => setUser(e.target.value)} aria-label="Zoho email" placeholder="sales3@thinkhealth.in" />
          <div className="relative">
            <input className="field pr-10 font-mono" type={show ? "text" : "password"} value={pass} onChange={(e) => setPass(e.target.value)} aria-label="Zoho app password" placeholder="Paste app password" autoComplete="off" />
            <button type="button" onClick={() => setShow((v) => !v)} className="absolute top-1/2 right-2 grid size-7 -translate-y-1/2 place-items-center rounded-lg text-slate-400 hover:text-slate-700" aria-label={show ? "Hide password" : "Show password"}>{show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button>
          </div>
          <Button type="submit" variant="primary" loading={busy} disabled={!pass.trim()}><PlugZap className="size-4" /> Connect</Button>
        </form>
      ) : (
        <p className="mt-4 rounded-xl bg-white px-3 py-2 text-sm text-slate-700 dark:bg-slate-900 dark:text-slate-200">For safety, connect on the <b>office computer that runs Sampark</b>: open <code>http://localhost:3000</code> there and come back to this panel.</p>
      )}
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      <details className="mt-3 text-xs text-slate-500">
        <summary className="cursor-pointer font-semibold">Not working?</summary>
        <ul className="mt-2 list-disc space-y-1 pl-4">
          <li>No “App Passwords” option? Two-factor sign-in is off for this account, so use the normal Zoho password for {user} instead.</li>
          <li>Still rejected? In Zoho Mail open <b>Settings › Mail Accounts › IMAP Access</b> and switch IMAP on (Zoho needs it for sending from apps).</li>
          <li>Your Zoho plan must include IMAP/SMTP access (Mail Lite or higher). The free plan doesn&apos;t allow it.</li>
        </ul>
      </details>
    </div>
  );
}

/** Default email attachments (brochures) + Zoho Mail connection status. */
export function AttachmentsPanel() {
  const { status, loaded, ready } = useMailStatus();
  const dialog = useDialog();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const files = status?.attachments ?? [];
  const total = files.reduce((n, a) => n + a.size, 0);

  const upload = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy(true);
    try {
      for (const f of list) await uploadAttachment(f);
      toast.success(list.length === 1 ? `${list[0].name} added` : `${list.length} files added`);
    } catch (e) {
      toast.error("Upload failed", { description: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (name: string) => {
    if (!(await dialog.confirm({ title: `Remove ${name}?`, text: "It will no longer be attached to follow-up emails.", confirmLabel: "Remove", danger: true }))) return;
    try { await deleteAttachment(name); toast.success("Removed"); } catch (e) { toast.error("Could not remove", { description: (e as Error).message }); }
  };

  const test = async () => {
    setTesting(true);
    const s = await mailStatus({ check: true });
    setTesting(false);
    if (s?.check?.ok) toast.success("Zoho Mail connected", { description: `Ready to send as ${s.from}` });
    else toast.error("Zoho Mail connection failed", { description: s?.check?.error ?? "Server not reachable" });
  };

  return (
    <section className="tone-panel tone-rose mt-5 rounded-[18px] p-5">
      <div className="flex flex-wrap items-start gap-3">
        <div className="grid size-10 place-items-center rounded-xl bg-sky-50 text-sky-600 dark:bg-sky-500/10"><Paperclip className="size-5" /></div>
        <div className="min-w-0 flex-1">
          <h2 className="font-bold">Email attachments &amp; Zoho Mail</h2>
          <p className="text-sm text-slate-500">These files are attached to every follow-up email by default. Reps can untick or add files per email.</p>
        </div>
        {status && (
          <div className="flex gap-2">
            {ready && <Button size="sm" variant="ghost" onClick={test} loading={testing}><PlugZap className="size-3.5" /> Test connection</Button>}
            {!status.readOnly && <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()} loading={busy}><Upload className="size-3.5" /> Add file</Button>}
            <input ref={fileRef} type="file" multiple hidden accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.jpg,.jpeg,.png,.webp,.txt,.csv,.zip" onChange={(e) => { upload(e.target.files); e.target.value = ""; }} />
          </div>
        )}
      </div>

      {!loaded ? (
        <div className="mt-4 flex items-center gap-2 text-sm text-slate-500"><Loader2 className="size-4 animate-spin" /> Checking mail server…</div>
      ) : !status ? (
        <div className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
          <CircleAlert className="mr-1.5 inline size-4 align-[-3px]" />
          Automatic email is available when the app runs on the office computer with <code className="font-semibold">npm start</code>. Right now emails open in Gmail / your mail app instead.
        </div>
      ) : (
        <>
          {ready ? (
            <div className="tone-card tone-emerald mt-4 flex flex-wrap items-center gap-2 rounded-xl p-3 text-sm text-emerald-100">
              <CheckCircle2 className="size-4 shrink-0" />
              <span className="flex-1">Connected. Follow-up emails go out automatically from <b>{status.from}</b> ({status.host}).</span>
              {status.canSetup && (
                <button onClick={async () => { if (await dialog.confirm({ title: "Disconnect Zoho Mail?", text: "Emails will open in Gmail instead until you connect again.", confirmLabel: "Disconnect", danger: true })) { await disconnectZoho(); toast("Zoho Mail disconnected"); } }} className="flex items-center gap-1 text-xs font-semibold text-emerald-900/70 hover:text-red-600 dark:text-emerald-200/70">
                  <Unplug className="size-3.5" /> Disconnect
                </button>
              )}
            </div>
          ) : (
            <ZohoConnect status={status} />
          )}
          <ul className="mt-3 space-y-2">
            {files.map((a) => (
              <li key={a.name} className="tone-card tone-rose rounded-xl px-3 py-2.5">
                <div className="flex items-center gap-3">
                  <FileText className="size-5 shrink-0 text-red-500" />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{a.name}</span>
                  <span className="text-xs text-slate-400">{formatSize(a.size)}</span>
                  <a href={attachmentUrl(a.name)} target="_blank" rel="noopener noreferrer" className="grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800" aria-label={`Open ${a.name}`}><ExternalLink className="size-4" /></a>
                  {!status.readOnly && <button onClick={() => remove(a.name)} className="grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10" aria-label={`Remove ${a.name}`}><Trash2 className="size-4" /></button>}
                </div>
                {!status.readOnly && <LinkField name={a.name} link={a.link} />}
              </li>
            ))}
            {!files.length && <li className="py-3 text-sm text-slate-400">No default attachments yet — add your brochures.</li>}
          </ul>
          {files.length > 0 && !status.readOnly && (
            <details className="mt-3 rounded-xl bg-[#25D366]/5 p-3 text-xs text-slate-600 ring-1 ring-[#25D366]/20 dark:text-slate-300" open={!files.some((f) => f.link)}>
              <summary className="cursor-pointer font-semibold text-[#128C7E] dark:text-[#25D366]">Brochures on WhatsApp: how to get the links (one time)</summary>
              <p className="mt-2">WhatsApp links can only carry text, so each brochure goes into the message as a download link. Attaching files automatically needs the paid WhatsApp Business API.</p>
              <ol className="mt-2 list-decimal space-y-1 pl-4">
                <li>Upload the PDF to <b>Zoho WorkDrive</b> or <b>Google Drive</b>.</li>
                <li>Click <b>Share</b> and set access to <b>Anyone with the link can view</b> (Zoho: <b>Share › External share › Create link</b>).</li>
                <li>Copy the link and paste it into the box under that file above. It saves when you click away.</li>
              </ol>
              <p className="mt-2">Every WhatsApp follow-up then lists the brochures as tappable links. On phones and laptops that support it, <b>Share PDFs</b> in the WhatsApp tab also attaches the files themselves.</p>
            </details>
          )}
          {files.length > 0 && (
            <p className={`mt-2 text-xs ${total > 20 * 1024 * 1024 ? "text-red-600" : "text-slate-400"}`}>Total {formatSize(total)} per email{total > 20 * 1024 * 1024 ? " — over Zoho's ~20 MB limit, remove a file" : ""}.</p>
          )}
        </>
      )}
    </section>
  );
}
