"use client";

import "leaflet/dist/leaflet.css";
import { useEffect } from "react";
import { MapContainer, TileLayer, CircleMarker, useMap } from "react-leaflet";
import { CATEGORY_COLORS, type TrendingIncidentMapData } from "@/app/components/trendingIncidentShared";

// Flies the real map to the active incident whenever it changes — this
// replaces an earlier hand-rolled CSS scale/translate "fake map" backdrop
// (just a dot grid, no actual geography) with the same free OSM tiles the
// Global Conflict Map already uses, so the camera move is over a real,
// recognizable world map instead of a blank radar texture.
function FlyToIncident({ incidents, currentIndex, active }: { incidents: TrendingIncidentMapData[]; currentIndex: number; active: boolean }) {
  const map = useMap();
  useEffect(() => {
    if (!active) return;
    const inc = incidents[currentIndex];
    if (!inc) return;
    map.flyTo([inc.latitude, inc.longitude], 5, { duration: 1.2 });
  }, [active, currentIndex, incidents, map]);
  return null;
}

export function IncidentBriefingMap({
  incidents,
  currentIndex,
  active,
}: {
  incidents: TrendingIncidentMapData[];
  currentIndex: number;
  active: boolean;
}) {
  return (
    <div className="trending-dark-tiles h-full w-full">
      <MapContainer
        center={[20, 10]}
        zoom={2}
        minZoom={2}
        zoomControl={false}
        dragging={false}
        scrollWheelZoom={false}
        doubleClickZoom={false}
        touchZoom={false}
        boxZoom={false}
        keyboard={false}
        attributionControl={false}
        className="h-full w-full"
        style={{ background: "#0a0c08" }}
      >
        <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
        {incidents.map((inc, i) => {
          const isCurrent = i === currentIndex;
          return (
            <CircleMarker
              key={inc.id}
              center={[inc.latitude, inc.longitude]}
              radius={isCurrent ? 10 : 5}
              pathOptions={{
                color: CATEGORY_COLORS[inc.category],
                fillColor: CATEGORY_COLORS[inc.category],
                fillOpacity: isCurrent ? 0.9 : 0.55,
                weight: isCurrent ? 2 : 1,
                opacity: isCurrent ? 1 : 0.6,
              }}
            />
          );
        })}
        <FlyToIncident incidents={incidents} currentIndex={currentIndex} active={active} />
      </MapContainer>
    </div>
  );
}
