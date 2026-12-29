import "server-only";
import { db } from "@/lib/db";
import { searchAircraftDetailsUpdate } from "@/lib/aircraftDetailsCandidates";
import { parseOperators, type AircraftOperator } from "@/lib/regionalKnowledge";

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
// Leaves headroom under the route's maxDuration for the in-flight search
// call plus DB writes to finish cleanly rather than being cut off mid-item.
const TIME_BUDGET_MS = 85 * 1000;

/**
 * Monthly end-of-month refresh of MilitaryAircraft platform details:
 * regional operator roster (catching a new acquisition, e.g. Singapore's
 * F-35) plus description/development/operationalHistory accuracy. Runs
 * fired from app/api/cron/regional-details-refresh/route.ts, which only
 * actually invokes this on the true last calendar day of the month.
 *
 * Same due-queue + time-budget shape as lib/aircraftNewsRun.ts: processes
 * the most-overdue aircraft first and stops within its slice of the shared
 * time budget, so a growing roster doesn't need a matching code change. A
 * search that returns nothing to change still stamps detailsRefreshedAt, so
 * a persistently up-to-date aircraft doesn't monopolize every run by
 * staying permanently "most overdue".
 */
export async function runAircraftDetailsRefresh() {
  const started = Date.now();
  const cutoff = new Date(started - THIRTY_DAYS_MS);

  const due = await db.militaryAircraft.findMany({
    where: {
      status: "PUBLISHED",
      OR: [{ detailsRefreshedAt: null }, { detailsRefreshedAt: { lt: cutoff } }],
    },
    orderBy: [{ detailsRefreshedAt: { sort: "asc", nulls: "first" } }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      manufacturer: true,
      description: true,
      development: true,
      operationalHistory: true,
      operatorsInRegion: true,
      sources: true,
    },
  });

  const results: { name: string; outcome: "updated" | "retained" | "error" }[] = [];

  for (const aircraft of due) {
    if (Date.now() - started > TIME_BUDGET_MS) break;

    try {
      const operators = parseOperators(aircraft.operatorsInRegion);
      const update = await searchAircraftDetailsUpdate({
        name: aircraft.name,
        manufacturer: aircraft.manufacturer,
        description: aircraft.description,
        development: aircraft.development,
        operationalHistory: aircraft.operationalHistory,
        currentOperators: operators.map((o) => ({ country: o.country, variant: o.variant, approxCount: o.approxCount })),
      });

      const hasChange =
        update &&
        (update.newOperators.length > 0 ||
          update.updatedOperators.length > 0 ||
          update.descriptionUpdate ||
          update.developmentUpdate ||
          update.operationalHistoryUpdate);

      if (update && hasChange) {
        let nextOperators = operators;

        if (update.newOperators.length > 0) {
          const added: AircraftOperator[] = update.newOperators.map((o) => ({
            country: o.country,
            variant: o.variant ?? undefined,
            approxCount: o.approxCount ?? undefined,
            notes: o.notes ?? undefined,
          }));
          nextOperators = [...nextOperators, ...added];
        }

        if (update.updatedOperators.length > 0) {
          nextOperators = nextOperators.map((existing) => {
            const match = update.updatedOperators.find((u) => u.country === existing.country);
            if (!match) return existing;
            return {
              ...existing,
              variant: match.variant ?? existing.variant,
              approxCount: match.approxCount ?? existing.approxCount,
              notes: match.notes ?? existing.notes,
            };
          });
        }

        let nextSources = aircraft.sources;
        if (update.sources.length > 0) {
          try {
            const existingSources = JSON.parse(aircraft.sources) as { name: string; url: string }[];
            const merged = [...existingSources];
            for (const s of update.sources) {
              if (!merged.some((e) => e.url === s.url)) merged.push(s);
            }
            nextSources = JSON.stringify(merged);
          } catch {
            // Leave sources untouched if the existing column isn't valid JSON.
          }
        }

        await db.militaryAircraft.update({
          where: { id: aircraft.id },
          data: {
            operatorsInRegion: JSON.stringify(nextOperators),
            description: update.descriptionUpdate ?? aircraft.description,
            development: update.developmentUpdate ?? aircraft.development,
            operationalHistory: update.operationalHistoryUpdate ?? aircraft.operationalHistory,
            sources: nextSources,
            detailsRefreshedAt: new Date(),
          },
        });
        results.push({ name: aircraft.name, outcome: "updated" });
      } else {
        await db.militaryAircraft.update({
          where: { id: aircraft.id },
          data: { detailsRefreshedAt: new Date() },
        });
        results.push({ name: aircraft.name, outcome: "retained" });
      }
    } catch (e) {
      console.error(`aircraft-details-refresh failed for ${aircraft.name}:`, e);
      results.push({ name: aircraft.name, outcome: "error" });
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
