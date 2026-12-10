"use client";

import { motion, useMotionValue, useSpring } from "framer-motion";
import { useRef, useState, type ReactNode } from "react";

type Props = {
  children: ReactNode;
  href?: string;
  onClick?: () => void;
  variant?: "core" | "ghost";
  className?: string;
};

/**
 * Liquid-glass encased button. "core" has a pulsing laser crimson core and a liquid fill
 * that rises (with a wavy meniscus) on hover. Slight magnetic pull toward the cursor.
 */
export function ChromeButton({ children, href, onClick, variant = "core", className = "" }: Props) {
  const ref = useRef<HTMLAnchorElement & HTMLButtonElement>(null);
  const [hover, setHover] = useState(false);
  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const x = useSpring(mx, { stiffness: 280, damping: 24, mass: 0.35 });
  const y = useSpring(my, { stiffness: 280, damping: 24, mass: 0.35 });

  const onMove = (e: React.PointerEvent) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    mx.set((e.clientX - (r.left + r.width / 2)) * 0.18);
    my.set((e.clientY - (r.top + r.height / 2)) * 0.25);
  };
  const reset = () => {
    mx.set(0);
    my.set(0);
    setHover(false);
  };

  const Tag = href ? motion.a : motion.button;
  const core = variant === "core";

  return (
    <Tag
      ref={ref}
      href={href}
      onClick={onClick}
      onPointerMove={onMove}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={reset}
      style={{ x, y }}
      whileTap={{ scale: 0.96 }}
      className={`glass group relative inline-flex cursor-pointer select-none items-center gap-3 overflow-hidden rounded-full px-7 py-3.5 font-mono text-[0.78rem] font-medium uppercase tracking-[0.2em] text-chrome will-change-transform focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-laser ${className}`}
      {...(href ? {} : { type: "button" as const })}
    >
      <span aria-hidden className="glass-rim" />
      {core && (
        <>
          <span aria-hidden className="laser-core absolute left-1/2 top-1/2 h-10 w-24 -translate-x-1/2 -translate-y-1/2" />
          <motion.span
            aria-hidden
            className="absolute inset-x-0 bottom-0 h-[160%]"
            initial={false}
            animate={{ y: hover ? "0%" : "100%" }}
            transition={{ type: "spring", stiffness: 180, damping: 22 }}
          >
            <svg className="absolute -top-2 left-0 h-3 w-[200%] liquid-wave" viewBox="0 0 200 12" preserveAspectRatio="none">
              <path d="M0 6 Q 12.5 0 25 6 T 50 6 T 75 6 T 100 6 T 125 6 T 150 6 T 175 6 T 200 6 V12 H0Z" fill="#ff0a3c" />
            </svg>
            <span className="absolute inset-0 top-1 bg-gradient-to-b from-laser to-laser-deep" />
          </motion.span>
        </>
      )}
      <span className="relative z-10 flex items-center gap-3 drop-shadow-[0_1px_1px_rgba(0,0,0,0.6)]">{children}</span>
    </Tag>
  );
}
