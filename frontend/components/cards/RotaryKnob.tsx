"use client";

import { motion, useSpring, useTransform } from "framer-motion";
import { useCallback, useEffect, useRef } from "react";

type Props = {
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  label: string;
  unit?: string;
  size?: number;
};

const SWEEP = 270; // degrees of travel
const START = -135;

/** Machined chrome rotary control with spring-loaded inertia. Drag or use arrow keys. */
export function RotaryKnob({ value, min, max, step, onChange, label, unit = "", size = 148 }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const toAngle = useCallback((v: number) => START + ((v - min) / (max - min)) * SWEEP, [min, max]);
  const angle = useSpring(toAngle(value), { stiffness: 320, damping: 26, mass: 0.7 });
  const arc = useTransform(angle, (a) => (a - START) / SWEEP);

  useEffect(() => {
    angle.set(toAngle(value));
  }, [value, angle, toAngle]);

  const commit = useCallback(
    (raw: number) => {
      const v = Math.min(max, Math.max(min, Math.round(raw / step) * step));
      if (v !== value) onChange(v);
    },
    [max, min, step, value, onChange],
  );

  const fromPointer = (e: React.PointerEvent | PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    let deg = (Math.atan2(e.clientX - cx, cy - e.clientY) * 180) / Math.PI; // 0 = up
    deg = Math.max(START, Math.min(START + SWEEP, deg));
    commit(min + ((deg - START) / SWEEP) * (max - min));
  };

  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture(e.pointerId);
    fromPointer(e);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (e.buttons !== 1) return;
    fromPointer(e);
  };
  const onKey = (e: React.KeyboardEvent) => {
    const big = (max - min) / 10;
    const map: Record<string, number> = {
      ArrowUp: step, ArrowRight: step, ArrowDown: -step, ArrowLeft: -step, PageUp: big, PageDown: -big,
    };
    if (e.key in map) {
      e.preventDefault();
      commit(value + map[e.key]);
    } else if (e.key === "Home") commit(min);
    else if (e.key === "End") commit(max);
  };

  const ticks = 28;
  const r = size / 2;
  const arcR = r - 6;
  const circ = 2 * Math.PI * arcR * (SWEEP / 360);
  const dash = useTransform(arc, (f) => `${f * circ} ${2 * Math.PI * arcR}`);

  return (
    <div className="flex flex-col items-center gap-3">
      <div
        ref={ref}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={`${value} ${unit}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onKeyDown={onKey}
        className="relative cursor-grab touch-none rounded-full outline-none focus-visible:ring-2 focus-visible:ring-laser/70 focus-visible:ring-offset-4 focus-visible:ring-offset-black active:cursor-grabbing"
        style={{ width: size, height: size }}
      >
        {/* tick ring + crimson energy arc */}
        <svg className="absolute inset-0" viewBox={`0 0 ${size} ${size}`} aria-hidden>
          {Array.from({ length: ticks + 1 }, (_, i) => {
            const a = ((START + (i / ticks) * SWEEP - 90) * Math.PI) / 180;
            const major = i % 7 === 0;
            const r1 = r - 2;
            const r2 = r - (major ? 11 : 7);
            return (
              <line key={i} x1={r + r1 * Math.cos(a)} y1={r + r1 * Math.sin(a)} x2={r + r2 * Math.cos(a)} y2={r + r2 * Math.sin(a)}
                stroke={major ? "rgba(226,228,233,0.55)" : "rgba(226,228,233,0.2)"} strokeWidth={major ? 1.5 : 1} />
            );
          })}
          <motion.circle
            cx={r} cy={r} r={arcR} fill="none" stroke="#ff0a3c" strokeWidth="2" strokeLinecap="round"
            style={{ strokeDasharray: dash, rotate: START - 90, originX: "50%", originY: "50%", filter: "drop-shadow(0 0 4px #ff0a3c)" }}
          />
        </svg>
        {/* knob body */}
        <motion.div
          className="absolute rounded-full"
          style={{
            inset: 18,
            rotate: angle,
            background:
              "repeating-conic-gradient(from 0deg, rgba(255,255,255,0.08) 0deg 2deg, rgba(0,0,0,0.12) 2deg 4deg), conic-gradient(from 200deg, #f4f5f7, #8e94a0 18%, #3b3f48 30%, #c9cdd5 45%, #ffffff 55%, #7d838f 70%, #2f333b 82%, #dfe2e8 100%)",
            boxShadow:
              "0 10px 24px rgba(0,0,0,0.8), 0 2px 4px rgba(0,0,0,0.9), inset 0 1px 1px rgba(255,255,255,0.9), inset 0 -3px 6px rgba(0,0,0,0.55)",
          }}
        >
          <div
            className="absolute rounded-full"
            style={{
              inset: 14,
              background: "radial-gradient(circle at 35% 30%, #ffffff 0%, #c9cdd5 25%, #6b717c 60%, #2b2e35 100%)",
              boxShadow: "inset 0 2px 3px rgba(255,255,255,0.6), inset 0 -2px 4px rgba(0,0,0,0.7), 0 1px 2px rgba(0,0,0,0.8)",
            }}
          />
          <div className="absolute left-1/2 top-2 h-4 w-1 -translate-x-1/2 rounded-full bg-laser laser-glow" />
        </motion.div>
      </div>
      <div className="text-center">
        <div className="font-display text-2xl font-semibold tabular-nums text-chrome">
          {value.toLocaleString("en-IN")}
          <span className="ml-1 text-sm text-chrome-muted">{unit}</span>
        </div>
        <div className="mono-label mt-0.5">{label}</div>
      </div>
    </div>
  );
}
