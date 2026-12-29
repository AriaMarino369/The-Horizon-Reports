import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { REGIONAL_KNOWLEDGE_COUNTRIES } from "@/lib/regionalKnowledge";

const MODEL = "claude-sonnet-5";

// "South China Sea" is a disputed-features bucket in Regional Knowledge, not
// a real operator nation — never a candidate for a new aircraft acquisition.
const OPERATOR_COUNTRIES = REGIONAL_KNOWLEDGE_COUNTRIES.filter((c) => c !== "South China Sea");

const operatorUpdateShape = {
  country: z.enum(OPERATOR_COUNTRIES as unknown as [string, ...string[]]),
  variant: z.string().nullable().describe("The specific variant/block this country operates or has ordered, if known, else null."),
  approxCount: z.number().nullable().describe("Approximate number on order or in service, if publicly reported, else null."),
  notes: z.string().nullable().describe("Short freeform note, e.g. 'First deliveries expected 2027' — else null."),
};

const AircraftDetailsUpdateSchema = z.object({
  newOperators: z
    .array(z.object(operatorUpdateShape))
    .describe(
      "Any of the tracked SEA/regional countries now confirmed (via a real, reasonably recent, reliable source) to have ordered, received, or begun operating this exact aircraft type, that are NOT already in the 'currently listed operators' list given below. Empty array if none — do not invent one."
    ),
  updatedOperators: z
    .array(z.object(operatorUpdateShape))
    .describe(
      "Material, sourced corrections to an operator ALREADY in the 'currently listed operators' list (e.g. a confirmed new delivery batch changing the approximate count) — not a restatement of what's already accurate. Empty array if none."
    ),
  descriptionUpdate: z
    .string()
    .nullable()
    .describe("A corrected/updated 2-4 sentence generic overview, ONLY if the current one given below is factually stale or wrong. Otherwise null — do not rewrite accurate text just to reword it."),
  developmentUpdate: z
    .string()
    .nullable()
    .describe("A corrected/updated development-history paragraph, ONLY if factually stale or wrong. Otherwise null."),
  operationalHistoryUpdate: z
    .string()
    .nullable()
    .describe("A corrected/updated global operational-history paragraph, ONLY if factually stale, or a genuinely significant worldwide service development is missing. Otherwise null."),
  sources: z
    .array(z.object({ name: z.string(), url: z.string() }))
    .describe("Sources backing any non-empty/non-null fields above. Empty array if every field above is empty/null."),
});

export type AircraftOperatorUpdate = {
  country: string;
  variant: string | null;
  approxCount: number | null;
  notes: string | null;
};

export type AircraftDetailsUpdate = {
  newOperators: AircraftOperatorUpdate[];
  updatedOperators: AircraftOperatorUpdate[];
  descriptionUpdate: string | null;
  developmentUpdate: string | null;
  operationalHistoryUpdate: string | null;
  sources: { name: string; url: string }[];
};

/**
 * Monthly accuracy/freshness check for ONE MilitaryAircraft platform page,
 * via Claude's own hosted web-search tool (same pattern as
 * lib/aircraftNewsCandidates.ts, which covers "Recent Events" on a
 * fortnightly cadence — this is a separate, monthly check of the platform's
 * core reference details and regional operator roster).
 *
 * The primary thing this catches: a tracked SEA/regional country newly
 * acquiring this aircraft type (e.g. Singapore's F-35 order) that isn't yet
 * reflected in operatorsInRegion. Secondarily, it opportunistically checks
 * the generic description/development/operationalHistory text for factual
 * drift. Returns null-safe "no change" values throughout rather than
 * inventing anything — the caller retains existing data wherever a field
 * comes back empty/null.
 */
export async function searchAircraftDetailsUpdate(aircraft: {
  name: string;
  manufacturer: string;
  description: string;
  development: string | null;
  operationalHistory: string | null;
  currentOperators: { country: string; variant?: string; approxCount?: number }[];
}): Promise<AircraftDetailsUpdate | null> {
  const client = new Anthropic();

  const currentOperatorsText =
    aircraft.currentOperators.length > 0
      ? aircraft.currentOperators
          .map((o) => `- ${o.country}${o.variant ? ` (${o.variant})` : ""}${o.approxCount ? `, ~${o.approxCount}` : ""}`)
          .join("\n")
      : "(none currently listed)";

  const system = `You are a research assistant for "The Horizon Reports", an open-source military intelligence briefing covering South East Asia and the wider region. Use web search to check for genuine, sourced updates to the "${aircraft.name}" (manufacturer: ${aircraft.manufacturer}) aircraft platform reference page.

Tracked regional countries: ${OPERATOR_COUNTRIES.join(", ")}.

Currently listed regional operators of this exact aircraft type:
${currentOperatorsText}

Current stored description:
"${aircraft.description}"

Current stored development history:
"${aircraft.development ?? "(none stored)"}"

Current stored operational history:
"${aircraft.operationalHistory ?? "(none stored)"}"

Your job, in order of priority:
1. Check whether any tracked regional country NOT in the list above has newly ordered, received, or begun operating this exact aircraft type (e.g. a government announcement, signed deal, or delivery) — this is the single most important thing to catch. Only report a country here if you find a real, reasonably current, reliable source (government/defence ministry release, Reuters, AP, Jane's, Defense News, Flight Global, or similarly established outlet) confirming it. Never guess or infer from rumor/analyst speculation alone.
2. Check whether any ALREADY-listed operator has a confirmed, sourced change worth updating (e.g. a new delivery batch changing the approximate in-service count) — not a cosmetic reword of something already accurate.
3. Only as a secondary check: verify the stored description/development/operational-history text above is still factually accurate and not missing a genuinely significant global development. If it reads fine, leave the corresponding field null — do not rewrite accurate text just to reword it.

Be conservative: when genuinely unsure, report nothing (empty arrays / null fields) rather than guessing. Never invent a country, order, source, or figure.`;

  const response = await client.messages.parse({
    model: MODEL,
    max_tokens: 2500,
    tools: [{ type: "web_search_20260209", name: "web_search", max_uses: 5 }],
    output_config: { effort: "medium", format: zodOutputFormat(AircraftDetailsUpdateSchema) },
    system,
    messages: [
      {
        role: "user",
        content: `Check for genuine, sourced updates to the ${aircraft.name}'s regional operator roster and reference details, and return the structured result.`,
      },
    ],
  });

  const parsed = response.parsed_output;
  if (!parsed) return null;

  const validUrls = parsed.sources.filter((s) => {
    try {
      new URL(s.url);
      return true;
    } catch {
      return false;
    }
  });

  return {
    newOperators: parsed.newOperators,
    updatedOperators: parsed.updatedOperators,
    descriptionUpdate: parsed.descriptionUpdate,
    developmentUpdate: parsed.developmentUpdate,
    operationalHistoryUpdate: parsed.operationalHistoryUpdate,
    sources: validUrls,
  };
}
