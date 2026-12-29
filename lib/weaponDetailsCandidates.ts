import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { REGIONAL_KNOWLEDGE_COUNTRIES } from "@/lib/regionalKnowledge";

const MODEL = "claude-sonnet-5";

const OPERATOR_COUNTRIES = REGIONAL_KNOWLEDGE_COUNTRIES.filter((c) => c !== "South China Sea");

const WeaponDetailsUpdateSchema = z.object({
  newOperators: z
    .array(z.object({ country: z.enum(OPERATOR_COUNTRIES as unknown as [string, ...string[]]) }))
    .describe(
      "Any tracked SEA/regional countries now confirmed (via a real, reasonably recent, reliable source) to field this exact weapon/munition, that are NOT already in the 'currently listed operators' list given below. Empty array if none — do not invent one."
    ),
  descriptionUpdate: z
    .string()
    .nullable()
    .describe("A corrected/updated 2-4 sentence overview, ONLY if the current one given below is factually stale or wrong. Otherwise null."),
  effectivenessUpdate: z
    .string()
    .nullable()
    .describe("A corrected/updated combat-record/effectiveness paragraph, ONLY if factually stale or a genuinely significant new combat use/kill claim is missing. Otherwise null."),
  guidanceUpdate: z.string().nullable().describe("A corrected guidance-type value, ONLY if the stored one is wrong. Otherwise null."),
  sources: z
    .array(z.object({ name: z.string(), url: z.string() }))
    .describe("Sources backing any non-empty/non-null fields above. Empty array if every field above is empty/null."),
});

export type WeaponDetailsUpdate = {
  newOperators: { country: string }[];
  descriptionUpdate: string | null;
  effectivenessUpdate: string | null;
  guidanceUpdate: string | null;
  sources: { name: string; url: string }[];
};

/**
 * Monthly accuracy/freshness check for ONE Weapon reference page, via
 * Claude's own hosted web-search tool — the weapon/munition counterpart of
 * lib/aircraftDetailsCandidates.ts. Primarily catches a tracked regional
 * country newly fielding this weapon that isn't yet reflected in
 * operatorsInRegion; secondarily checks description/effectiveness/guidance
 * text for factual drift. Returns null-safe "no change" values rather than
 * inventing anything.
 */
export async function searchWeaponDetailsUpdate(weapon: {
  name: string;
  manufacturer: string;
  description: string;
  effectiveness: string | null;
  guidance: string | null;
  currentOperators: { country: string }[];
}): Promise<WeaponDetailsUpdate | null> {
  const client = new Anthropic();

  const currentOperatorsText =
    weapon.currentOperators.length > 0 ? weapon.currentOperators.map((o) => `- ${o.country}`).join("\n") : "(none currently listed)";

  const system = `You are a research assistant for "The Horizon Reports", an open-source military intelligence briefing covering South East Asia and the wider region. Use web search to check for genuine, sourced updates to the "${weapon.name}" (manufacturer: ${weapon.manufacturer}) weapon/munition reference page.

Tracked regional countries: ${OPERATOR_COUNTRIES.join(", ")}.

Currently listed regional operators fielding this exact weapon:
${currentOperatorsText}

Current stored description:
"${weapon.description}"

Current stored effectiveness/combat record:
"${weapon.effectiveness ?? "(none stored)"}"

Current stored guidance type:
"${weapon.guidance ?? "(none stored)"}"

Your job, in order of priority:
1. Check whether any tracked regional country NOT in the list above is now confirmed to field this exact weapon (e.g. a signed arms deal, delivery, or integration announcement) — this is the single most important thing to catch. Only report a country here if you find a real, reasonably current, reliable source (government/defence ministry release, Reuters, AP, Jane's, Defense News, or similarly established outlet). Never guess or infer from rumor/analyst speculation alone.
2. Only as a secondary check: verify the stored description/effectiveness/guidance text above is still factually accurate and not missing a genuinely significant development (e.g. a notable new combat use). If it reads fine, leave the corresponding field null — do not rewrite accurate text just to reword it.

Be conservative: when genuinely unsure, report nothing (empty arrays / null fields) rather than guessing. Never invent a country, deal, source, or figure.`;

  const response = await client.messages.parse({
    model: MODEL,
    max_tokens: 2000,
    tools: [{ type: "web_search_20260209", name: "web_search", max_uses: 5 }],
    output_config: { effort: "medium", format: zodOutputFormat(WeaponDetailsUpdateSchema) },
    system,
    messages: [
      {
        role: "user",
        content: `Check for genuine, sourced updates to the ${weapon.name}'s regional operator roster and reference details, and return the structured result.`,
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
    descriptionUpdate: parsed.descriptionUpdate,
    effectivenessUpdate: parsed.effectivenessUpdate,
    guidanceUpdate: parsed.guidanceUpdate,
    sources: validUrls,
  };
}
