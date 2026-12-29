// Types/constants/helpers shared between TrendingNewsMap.tsx (which pulls in
// react-leaflet, a browser-only library that touches `window` at module
// import time) and anything else that needs this data shape — like
// IncidentBriefingPlayer — without pulling react-leaflet's side-effecting
// import along with it. Importing a *value* (not just a type) from
// TrendingNewsMap.tsx anywhere outside its own dynamic(..., { ssr: false })
// loader would crash SSR for whatever page renders it, so category
// labels/colors and the flag-emoji helper live here instead.

export type TrendingIncidentMapData = {
  id: string;
  country: string;
  countryCode: string | null;
  latitude: number;
  longitude: number;
  category: "AIRSTRIKE" | "UAV_DRONE" | "AIR_DEFENSE" | "AIRCRAFT_LOSS" | "NON_KINETIC" | "OTHER";
  title: string;
  summary: string;
  sourceName: string;
  sourceUrl: string;
  originalLanguage: string | null;
  publishedAt: string | null; // ISO
};

export const CATEGORY_LABELS: Record<TrendingIncidentMapData["category"], string> = {
  AIRSTRIKE: "Airstrike",
  UAV_DRONE: "UAV / Drone",
  AIR_DEFENSE: "Air Defence",
  AIRCRAFT_LOSS: "Aircraft Loss",
  NON_KINETIC: "Non-Kinetic",
  OTHER: "Other",
};

// Fixed categorical hues against the dark basemap — kept distinct and
// legible without implying a severity ranking.
export const CATEGORY_COLORS: Record<TrendingIncidentMapData["category"], string> = {
  AIRSTRIKE: "#d9463c",
  UAV_DRONE: "#3987e5",
  AIR_DEFENSE: "#c98500",
  AIRCRAFT_LOSS: "#b03cd9",
  NON_KINETIC: "#2f9e44",
  OTHER: "#a3a68c",
};

export function flagEmoji(cca2: string | null): string {
  if (!cca2 || cca2.length !== 2) return "🏳️";
  const codePoints = [...cca2.toUpperCase()].map((c) => 127397 + c.charCodeAt(0));
  return String.fromCodePoint(...codePoints);
}
