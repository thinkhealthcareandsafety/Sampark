import { HeartPulse } from "lucide-react";
import { cn } from "@/lib/utils";

// Arrows radiating from the cube: [angle in degrees, length in px].
const RAYS: [number, number][] = [[-118, 210], [-62, 175], [-28, 150], [8, 230], [34, 170], [150, 160], [196, 240], [222, 170], [-160, 130], [118, 120]];

/** A small 3D cube carrying the Sampark mark, with thin arrows fanning out — the hero centrepiece. */
export function LogoCube({ className, size = 84 }: { className?: string; size?: number }) {
  const half = size / 2;
  const face = "absolute inset-0 grid place-items-center border border-white/25";
  return (
    <div className={cn("pointer-events-none", className ?? "relative")} style={{ width: size, height: size }} aria-hidden>
      <svg className="absolute top-1/2 left-1/2 overflow-visible" width="1" height="1">
        <defs>
          <marker id="ray-tip" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0 0 L10 5 L0 10" fill="none" stroke="rgb(255 255 255 / 0.55)" strokeWidth="1.4" />
          </marker>
        </defs>
        {RAYS.map(([deg, len], i) => {
          const a = (deg * Math.PI) / 180;
          const r0 = size * 0.75;
          return (
            <line
              key={i}
              x1={Math.cos(a) * r0} y1={Math.sin(a) * r0}
              x2={Math.cos(a) * (r0 + len)} y2={Math.sin(a) * (r0 + len)}
              stroke="rgb(255 255 255 / 0.28)" strokeWidth="1" markerEnd="url(#ray-tip)"
            />
          );
        })}
      </svg>
      <div className="cube-scene absolute inset-0" style={{ perspective: size * 9 }}>
        <div className="cube relative size-full">
          <div className={face} style={{ transform: `translateZ(${half}px)`, background: "linear-gradient(150deg, #6f5a55, #2e2220)" }}>
            <HeartPulse className="text-white/85" style={{ width: size * 0.42, height: size * 0.42 }} strokeWidth={1.4} />
          </div>
          <div className={face} style={{ transform: `rotateY(90deg) translateZ(${half}px)`, background: "linear-gradient(150deg, #4a3a37, #1c1413)" }} />
          <div className={face} style={{ transform: `rotateX(90deg) translateZ(${half}px)`, background: "linear-gradient(150deg, #a8928c, #6b5753)" }} />
          <div className={face} style={{ transform: `rotateY(-90deg) translateZ(${half}px)`, background: "#2a1f1d" }} />
          <div className={face} style={{ transform: `rotateY(180deg) translateZ(${half}px)`, background: "#2a1f1d" }} />
          <div className={face} style={{ transform: `rotateX(-90deg) translateZ(${half}px)`, background: "#1a1211" }} />
        </div>
      </div>
    </div>
  );
}
