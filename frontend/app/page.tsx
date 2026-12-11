import { ExplainSection } from "@/components/ExplainSection";
import { ForecastSection } from "@/components/ForecastSection";
import { GrainOverlay } from "@/components/GrainOverlay";
import { Hero } from "@/components/Hero";
import { LiquidCanvasMount } from "@/components/LiquidCanvasMount";
import { LiquidFilters } from "@/components/LiquidFilters";
import { ModelsSection } from "@/components/ModelsSection";
import { Navbar } from "@/components/Navbar";
import { Sidebar } from "@/components/Sidebar";
import { TelemetryGrid } from "@/components/TelemetryGrid";
import { WhatIfLab } from "@/components/WhatIfLab";
import { DashboardProvider } from "@/lib/store";

export default function Home() {
  return (
    <DashboardProvider>
      <LiquidFilters />
      <LiquidCanvasMount />
      <Sidebar />
      <Navbar />
      <div className="relative z-10 lg:pl-[304px]">
        <main className="mx-auto max-w-[1600px]">
          <Hero />
          <TelemetryGrid />
          <ForecastSection />
          <ExplainSection />
          <WhatIfLab />
          <ModelsSection />
        </main>
      </div>
      <GrainOverlay />
    </DashboardProvider>
  );
}
