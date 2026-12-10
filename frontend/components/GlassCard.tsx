"use client";

import type { ElementType, ReactNode } from "react";
import { useSpecularGlint } from "@/lib/hooks";

type Props = {
  children: ReactNode;
  className?: string;
  as?: ElementType;
  /** Corner radius utility; defaults to rounded-[28px]. */
  radius?: string;
  id?: string;
  label?: string;
};

/**
 * Liquid glass surface: deep tinted fill + backdrop blur, 1px specular rim (rippled by an
 * SVG turbulence filter), inset depth shadows, and a cursor-tracking specular glint.
 */
export function GlassCard({ children, className = "", as: Tag = "div", radius = "rounded-[28px]", id, label }: Props) {
  const ref = useSpecularGlint<HTMLElement>();
  return (
    <Tag ref={ref} id={id} aria-label={label} data-glass className={`glass ${radius} ${className}`}>
      <span aria-hidden className="glass-glint" />
      <span aria-hidden className="glass-rim" />
      <span aria-hidden className="glass-rim-glint" />
      <div className="relative z-[4] flex h-full flex-col">{children}</div>
    </Tag>
  );
}

export function CardHeader({ kicker, title, right }: { kicker: string; title: string; right?: ReactNode }) {
  return (
    <div className="mb-4 flex shrink-0 items-start justify-between gap-3">
      <div>
        <div className="mono-label">{kicker}</div>
        <h3 className="mt-1 font-display text-lg font-semibold tracking-tight text-chrome">{title}</h3>
      </div>
      {right}
    </div>
  );
}
