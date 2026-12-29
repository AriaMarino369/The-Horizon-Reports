import "server-only";
import { db } from "@/lib/db";
import { searchAirbaseDetailsUpdate } from "@/lib/airbaseDetailsCandidates";

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const TIME_BUDGET_MS = 60 * 1000;

/**
 * Monthly end-of-month refresh of MilitaryAirbase description/runway
 * details. Scoped to the base's own top-level fields only — resident-unit
 * tenancy (AirbaseUnit rows) is intentionally untouched by this automated
 * pass; see lib/airbaseDetailsCandidates.ts for why. The airbase
 * counterpart of lib/aircraftDetailsRun.ts — same due-queue + time-budget
 * shape.
 */
export async function runAirbaseDetailsRefresh() {
  const started = Date.now();
  const cutoff = new Date(started - THIRTY_DAYS_MS);

  const due = await db.militaryAirbase.findMany({
    where: {
      status: "PUBLISHED",
      OR: [{ detailsRefreshedAt: null }, { detailsRefreshedAt: { lt: cutoff } }],
    },
    orderBy: [{ detailsRefreshedAt: { sort: "asc", nulls: "first" } }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      country: true,
      operator: true,
      description: true,
      runwayLengthFt: true,
      runwayWidthFt: true,
      elevationFt: true,
      runwayCount: true,
      sources: true,
    },
  });

  const results: { name: string; outcome: "updated" | "retained" | "error" }[] = [];

  for (const airbase of due) {
    if (Date.now() - started > TIME_BUDGET_MS) break;

    try {
      const update = await searchAirbaseDetailsUpdate({
        name: airbase.name,
        country: airbase.country,
        operator: airbase.operator,
        description: airbase.description,
        runwayLengthFt: airbase.runwayLengthFt,
        runwayWidthFt: airbase.runwayWidthFt,
        elevationFt: airbase.elevationFt,
        runwayCount: airbase.runwayCount,
      });

      const hasChange =
        update &&
        (update.descriptionUpdate ||
          update.runwayLengthFt !== null ||
          update.runwayWidthFt !== null ||
          update.elevationFt !== null ||
          update.runwayCount !== null);

      if (update && hasChange) {
        let nextSources = airbase.sources;
        if (update.sources.length > 0) {
          try {
            const existingSources = JSON.parse(airbase.sources) as { name: string; url: string }[];
            const merged = [...existingSources];
            for (const s of update.sources) {
              if (!merged.some((e) => e.url === s.url)) merged.push(s);
            }
            nextSources = JSON.stringify(merged);
          } catch {
            // Leave sources untouched if the existing column isn't valid JSON.
          }
        }

        await db.militaryAirbase.update({
          where: { id: airbase.id },
          data: {
            description: update.descriptionUpdate ?? airbase.description,
            runwayLengthFt: update.runwayLengthFt ?? airbase.runwayLengthFt,
            runwayWidthFt: update.runwayWidthFt ?? airbase.runwayWidthFt,
            elevationFt: update.elevationFt ?? airbase.elevationFt,
            runwayCount: update.runwayCount ?? airbase.runwayCount,
            sources: nextSources,
            detailsRefreshedAt: new Date(),
          },
        });
        results.push({ name: airbase.name, outcome: "updated" });
      } else {
        await db.militaryAirbase.update({
          where: { id: airbase.id },
          data: { detailsRefreshedAt: new Date() },
        });
        results.push({ name: airbase.name, outcome: "retained" });
      }
    } catch (e) {
      console.error(`airbase-details-refresh failed for ${airbase.name}:`, e);
      results.push({ name: airbase.name, outcome: "error" });
    }
  }

  return {
    due: due.length,
    processed: results.length,
    updated: results.filter((r) => r.outcome === "updated").length,
    retained: results.filter((r) => r.outcome === "retained").length,
    errors: results.filter((r) => r.outcome === "error").length,
    remaining: due.length - results.length,
  };
}
