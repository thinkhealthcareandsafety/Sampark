"use client";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Camera, Loader2, SwitchCamera } from "lucide-react";
import { Button, Modal } from "./ui";

/**
 * Live camera inside the app (works on laptops and phones). Each shot becomes a JPEG file
 * handed to the card reader; the window stays open for the next card.
 * If the camera can't start, `onFallback` opens the phone's camera / file picker instead.
 */
export function CameraCapture({ open, onClose, onCapture, onFallback }: {
  open: boolean; onClose: () => void; onCapture: (f: File) => void; onFallback: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [facing, setFacing] = useState<"environment" | "user">("environment");
  const [ready, setReady] = useState(false);
  const [shots, setShots] = useState(0);
  const [flash, setFlash] = useState(false);

  useEffect(() => {
    if (!open) return;
    let stream: MediaStream | null = null;
    let cancelled = false;
    setReady(false);
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("no camera api");
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 2560 }, height: { ideal: 1440 } }, audio: false });
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
        const v = videoRef.current;
        if (v) { v.srcObject = stream; await v.play().catch(() => undefined); setReady(true); }
      } catch (e) {
        if (cancelled) return;
        const denied = (e as Error).name === "NotAllowedError";
        toast.error(denied ? "Camera permission blocked" : "Couldn't start the camera", { description: denied ? "Allow camera access in the browser's address bar, or use Upload photos." : "Opening the photo picker instead." });
        onClose();
        if (!denied) onFallback();
      }
    })();
    return () => { cancelled = true; stream?.getTracks().forEach((t) => t.stop()); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, facing]);

  useEffect(() => { if (open) setShots(0); }, [open]);

  const snap = () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const c = document.createElement("canvas");
    // Keep exactly what the preview shows (it is a 4:3 window onto the camera picture), so the card fills the photo.
    const w = Math.min(v.videoWidth, (v.videoHeight * 4) / 3), h = (w * 3) / 4;
    c.width = Math.round(w); c.height = Math.round(h);
    c.getContext("2d")!.drawImage(v, (v.videoWidth - w) / 2, (v.videoHeight - h) / 2, w, h, 0, 0, c.width, c.height);
    c.toBlob((b) => {
      if (!b) return;
      onCapture(new File([b], `card-${Date.now()}.jpg`, { type: "image/jpeg" }));
      setShots((n) => n + 1);
      setFlash(true); setTimeout(() => setFlash(false), 180);
    }, "image/jpeg", 0.92);
  };

  return (
    <Modal open={open} onClose={onClose} size="lg" title="Camera" subtitle="Hold the card flat inside the frame, in good light, then tap Capture.">
      <div className="relative overflow-hidden rounded-2xl bg-black">
        <video ref={videoRef} playsInline muted className="aspect-[4/3] w-full object-cover" />
        {!ready && <div className="absolute inset-0 grid place-items-center text-sm text-slate-300"><span className="flex items-center gap-2"><Loader2 className="size-4 animate-spin" /> Starting camera…</span></div>}
        <div className="pointer-events-none absolute inset-[12%_8%] rounded-xl border-2 border-white/70 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
        {flash && <div className="absolute inset-0 bg-white/70" />}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" onClick={() => setFacing((f) => (f === "environment" ? "user" : "environment"))}><SwitchCamera className="size-4" /> Switch camera</Button>
        <span className="text-xs text-slate-400">{shots ? `${shots} card${shots > 1 ? "s" : ""} captured — reading below` : ""}</span>
        <div className="flex-1" />
        <Button variant="outline" onClick={onClose}>{shots ? "Done" : "Cancel"}</Button>
        <Button variant="primary" size="lg" onClick={snap} disabled={!ready}><Camera className="size-5" /> Capture</Button>
      </div>
    </Modal>
  );
}
