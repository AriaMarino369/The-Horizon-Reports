import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";

const MODEL = "claude-sonnet-5";

const AirbaseDetailsUpdateSchema = z.object({
  descriptionUpdate: z
    .string()
    .nullable()
    .describe("A corrected/updated 1-3 sentence description (role of the base, general context), ONLY if the current one given below is factually stale or wrong. Otherwise null."),
  runwayLengthFt: z.number().nullable().describe("Corrected longest-runway length in feet, ONLY if the stored value is wrong. Otherwise null."),
  runwayWidthFt: z.number().nullable().describe("Corrected runway width in feet, ONLY if the stored value is wrong. Otherwise null."),
  elevationFt: z.number().nullable().describe("Corrected field elevation in feet, ONLY if the stored value is wrong. Otherwise null."),
  runwayCount: z.number().nullable().describe("Corrected number of runways, ONLY if the stored value is wrong (e.g. a new runway opened). Otherwise null."),
  sources: z
    .array(z.object({ name: z.string(), url: z.string() }))
    .describe("Sources backing any non-null fields above. Empty array if every field above is null."),
});

export type AirbaseDetailsUpdate = {
  descriptionUpdate: string | null;
  runwayLengthFt: number | null;
  runwayWidthFt: number | null;
  elevationFt: number | null;
  runwayCount: number | null;
  sources: { name: string; url: string }[];
};

/**
 * Monthly accuracy/freshness check for ONE MilitaryAirbase reference page,
 * via Claude's own hosted web-search tool — the airbase counterpart of
 * lib/aircraftDetailsCandidates.ts. Scoped to the base's own top-level
 * description/runway facts only — resident-unit tenancy (AirbaseUnit rows,
 * e.g. a squadron re-equipping with a new type) is each unit's own
 * separately-sourced record and is NOT touched by this automated pass, to
 * avoid an automated job silently overwriting carefully-sourced per-unit
 * detail. Returns null-safe "no change" values rather than inventing
 * anything.
 */
export async function searchAirbaseDetailsUpdate(airbase: {
  name: string;
  country: string;
  operator: string;
  description: string;
  runwayLengthFt: number | null;
  runwayWidthFt: number | null;
  elevationFt: number | null;
  runwayCount: number | null;
}): Promise<AirbaseDetailsUpdate | null> {
  const client = new Anthropic();

  const system = `You are a research assistant for "The Horizon Reports", an open-source military intelligence briefing covering South East Asia and the wider region. Use web search to check for genuine, sourced updates to the "${airbase.name}" airbase reference page (${airbase.country}, operated by ${airbase.operator}).

Current stored description:
"${airbase.description}"

Current stored runway facts:
- Longest runway length (ft): ${airbase.runwayLengthFt ?? "(not stored)"}
- Runway width (ft): ${airbase.runwayWidthFt ?? "(not stored)"}
- Field elevation (ft): ${airbase.elevationFt ?? "(not stored)"}
- Runway count: ${airbase.runwayCount ?? "(not stored)"}

Your job: verify the stored description and runway facts above are still accurate. Only report a field if you find a real, reasonably current, reliable source (official government/air force release, AIP/aeronautical publication, Jane's, Defense News, or similarly established outlet) showing the stored value is wrong or stale (e.g. a runway extension, a changed role, a base reassigned to a different operator). Do not report cosmetic rewording of something already accurate — leave a field null if it's fine as-is.

Be conservative: when genuinely unsure, report nothing (null fields) rather than guessing. Never invent a figure or source.`;

  const response = await client.messages.parse({
    model: MODEL,
    max_tokens: 1500,
    tools: [{ type: "web_search_20260209", name: "web_search", max_uses: 4 }],
    output_config: { effort: "medium", format: zodOutputFormat(AirbaseDetailsUpdateSchema) },
    system,
    messages: [
      {
        role: "user",
        content: `Check for genuine, sourced updates to ${airbase.name}'s description and runway facts, and return the structured result.`,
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
    descriptionUpdate: parsed.descriptionUpdate,
    runwayLengthFt: parsed.runwayLengthFt,
    runwayWidthFt: parsed.runwayWidthFt,
    elevationFt: parsed.elevationFt,
    runwayCount: parsed.runwayCount,
    sources: validUrls,
  };
}
