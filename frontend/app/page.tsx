import { ForecastSection } from "@/components/ForecastSection";
import { GrainOverlay } from "@/components/GrainOverlay";
import { Hero } from "@/components/Hero";
import { LensCursor } from "@/components/LensCursor";
import { LiquidCanvasMount } from "@/components/LiquidCanvasMount";
import { LiquidFilters } from "@/components/LiquidFilters";
import { ModelsSection } from "@/components/ModelsSection";
import { Navbar } from "@/components/Navbar";
import { TelemetryGrid } from "@/components/TelemetryGrid";
import { WhatIfLab } from "@/components/WhatIfLab";
import { DashboardProvider } from "@/lib/store";

export default function Home() {
  return (
    <DashboardProvider>
      <LiquidFilters />
      <LiquidCanvasMount />
      <Navbar />
      <main className="relative z-10 mx-auto max-w-[1600px]">
        <Hero />
        <TelemetryGrid />
        <ForecastSection />
        <WhatIfLab />
        <ModelsSection />
      </main>
      <LensCursor />
      <GrainOverlay />
    </DashboardProvider>
  );
}
