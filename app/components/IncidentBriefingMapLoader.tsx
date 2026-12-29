"use client";

import dynamic from "next/dynamic";
import type { TrendingIncidentMapData } from "@/app/components/trendingIncidentShared";

// Same ssr:false pattern as TrendingNewsMapLoader — react-leaflet/leaflet
// touch `window` at module-evaluation time, which crashes SSR if imported
// directly from a component that a Server Component renders without this
// dynamic wrapper in between.
const Map = dynamic(() => import("@/app/components/IncidentBriefingMap").then((m) => m.IncidentBriefingMap), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full items-center justify-center bg-[#0a0c08] font-mono text-xs text-muted">
      Loading map…
    </div>
  ),
});

export function IncidentBriefingMapLoader(props: {
  incidents: TrendingIncidentMapData[];
  currentIndex: number;
  active: boolean;
}) {
  return <Map {...props} />;
}
