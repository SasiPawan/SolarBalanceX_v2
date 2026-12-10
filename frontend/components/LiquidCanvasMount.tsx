"use client";

import dynamic from "next/dynamic";
import { Component, type ReactNode } from "react";

// WebGL only exists in the browser: load the scene client-side to avoid hydration mismatches.
const LiquidCanvas = dynamic(() => import("./LiquidCanvas"), { ssr: false });

/** If WebGL is unavailable the page simply keeps its CSS obsidian/crimson background. */
class WebGLBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function LiquidCanvasMount() {
  return (
    <WebGLBoundary>
      <LiquidCanvas />
    </WebGLBoundary>
  );
}
