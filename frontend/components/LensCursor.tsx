"use client";

import { motion, useMotionValue, useSpring } from "framer-motion";
import { useEffect, useState } from "react";

const INTERACTIVE = "a, button, input, select, textarea, [role='slider'], [data-interactive]";

/**
 * Crimson laser pinpoint that swells into a refractive lens over interactive glass.
 * Only on precise pointers (mouse / trackpad); touch devices keep native behaviour.
 */
export function LensCursor() {
  const [enabled, setEnabled] = useState(false);
  const [mode, setMode] = useState<"dot" | "glass" | "control">("dot");
  const [visible, setVisible] = useState(false);
  const mx = useMotionValue(-100);
  const my = useMotionValue(-100);
  const x = useSpring(mx, { stiffness: 900, damping: 50, mass: 0.25 });
  const y = useSpring(my, { stiffness: 900, damping: 50, mass: 0.25 });
  const lx = useSpring(mx, { stiffness: 260, damping: 26, mass: 0.6 });
  const ly = useSpring(my, { stiffness: 260, damping: 26, mass: 0.6 });

  useEffect(() => {
    const fine = window.matchMedia("(pointer: fine)").matches;
    if (!fine) return;
    setEnabled(true);
    document.documentElement.classList.add("lens-cursor");
    let frame = 0;
    let px = 0;
    let py = 0;
    let target: Element | null = null;
    const flush = () => {
      frame = 0;
      mx.set(px);
      my.set(py);
      const t = target as HTMLElement | null;
      setMode(t?.closest(INTERACTIVE) ? "control" : t?.closest("[data-glass]") ? "glass" : "dot");
    };
    const move = (e: PointerEvent) => {
      px = e.clientX;
      py = e.clientY;
      target = e.target as Element | null;
      setVisible(true);
      if (!frame) frame = requestAnimationFrame(flush);
    };
    const leave = () => setVisible(false);
    window.addEventListener("pointermove", move, { passive: true });
    document.addEventListener("pointerleave", leave);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", move);
      document.removeEventListener("pointerleave", leave);
      document.documentElement.classList.remove("lens-cursor");
    };
  }, [mx, my]);

  if (!enabled) return null;
  const size = mode === "control" ? 58 : mode === "glass" ? 30 : 0;

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-[80]" style={{ opacity: visible ? 1 : 0 }}>
      <motion.div
        className="absolute left-0 top-0 rounded-full"
        style={{ x: lx, y: ly, translateX: "-50%", translateY: "-50%" }}
        animate={{ width: size, height: size, opacity: size ? 1 : 0 }}
        transition={{ type: "spring", stiffness: 300, damping: 22 }}
      >
        <div
          className="h-full w-full rounded-full"
          style={{
            backdropFilter: "blur(0.5px) saturate(170%) brightness(1.18) contrast(1.08)",
            WebkitBackdropFilter: "blur(0.5px) saturate(170%) brightness(1.18) contrast(1.08)",
            boxShadow:
              "inset 0 1px 2px rgba(255,255,255,0.7), inset 2px 0 4px rgba(255,77,109,0.45), inset -2px 0 4px rgba(120,180,255,0.25), inset 0 -3px 8px rgba(0,0,0,0.55), 0 0 18px rgba(255,10,60,0.25)",
            border: "1px solid rgba(255,255,255,0.22)",
          }}
        />
      </motion.div>
      <motion.div
        className="absolute left-0 top-0 h-[6px] w-[6px] rounded-full bg-laser-spec"
        style={{
          x,
          y,
          translateX: "-50%",
          translateY: "-50%",
          boxShadow: "0 0 6px #ff0a3c, 0 0 16px rgba(255,10,60,0.7), 0 0 2px #fff inset",
        }}
      />
    </div>
  );
}
