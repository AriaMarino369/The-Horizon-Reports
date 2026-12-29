import "server-only";
import { db } from "@/lib/db";
import { searchWeaponDetailsUpdate } from "@/lib/weaponDetailsCandidates";

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const TIME_BUDGET_MS = 85 * 1000;

type WeaponOperator = { country: string; sources?: { name: string; url: string }[] };

/**
 * Monthly end-of-month refresh of Weapon reference details: regional
 * operator roster (catching a new acquisition) plus
 * description/effectiveness/guidance accuracy. The weapon counterpart of
 * lib/aircraftDetailsRun.ts — same due-queue + time-budget shape.
 */
export async function runWeaponDetailsRefresh() {
  const started = Date.now();
  const cutoff = new Date(started - THIRTY_DAYS_MS);

  const due = await db.weapon.findMany({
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
      effectiveness: true,
      guidance: true,
      operatorsInRegion: true,
      sources: true,
    },
  });

  const results: { name: string; outcome: "updated" | "retained" | "error" }[] = [];

  for (const weapon of due) {
    if (Date.now() - started > TIME_BUDGET_MS) break;

    try {
      let operators: WeaponOperator[] = [];
      try {
        operators = weapon.operatorsInRegion ? (JSON.parse(weapon.operatorsInRegion) as WeaponOperator[]) : [];
      } catch {
        operators = [];
      }

      const update = await searchWeaponDetailsUpdate({
        name: weapon.name,
        manufacturer: weapon.manufacturer,
        description: weapon.description,
        effectiveness: weapon.effectiveness,
        guidance: weapon.guidance,
        currentOperators: operators.map((o) => ({ country: o.country })),
      });

      const hasChange =
        update && (update.newOperators.length > 0 || update.descriptionUpdate || update.effectivenessUpdate || update.guidanceUpdate);

      if (update && hasChange) {
        let nextOperators = operators;
        if (update.newOperators.length > 0) {
          const added: WeaponOperator[] = update.newOperators
            .filter((o) => !operators.some((e) => e.country === o.country))
            .map((o) => ({ country: o.country }));
          nextOperators = [...nextOperators, ...added];
        }

        let nextSources = weapon.sources;
        if (update.sources.length > 0) {
          try {
            const existingSources = JSON.parse(weapon.sources) as { name: string; url: string }[];
            const merged = [...existingSources];
            for (const s of update.sources) {
              if (!merged.some((e) => e.url === s.url)) merged.push(s);
            }
            nextSources = JSON.stringify(merged);
          } catch {
            // Leave sources untouched if the existing column isn't valid JSON.
          }
        }

        await db.weapon.update({
          where: { id: weapon.id },
          data: {
            operatorsInRegion: JSON.stringify(nextOperators),
            description: update.descriptionUpdate ?? weapon.description,
            effectiveness: update.effectivenessUpdate ?? weapon.effectiveness,
            guidance: update.guidanceUpdate ?? weapon.guidance,
            sources: nextSources,
            detailsRefreshedAt: new Date(),
          },
        });
        results.push({ name: weapon.name, outcome: "updated" });
      } else {
        await db.weapon.update({
          where: { id: weapon.id },
          data: { detailsRefreshedAt: new Date() },
        });
        results.push({ name: weapon.name, outcome: "retained" });
      }
    } catch (e) {
      console.error(`weapon-details-refresh failed for ${weapon.name}:`, e);
      results.push({ name: weapon.name, outcome: "error" });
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
