import type { NextRequest } from "next/server";
import { runAirbaseDetailsRefresh } from "@/lib/airbaseDetailsRun";
import { runAircraftDetailsRefresh } from "@/lib/aircraftDetailsRun";
import { runWeaponDetailsRefresh } from "@/lib/weaponDetailsRun";

export const maxDuration = 300;

// Cron expressions can't address "the last day of the month" directly (it
// moves between the 28th and the 31st), so vercel.json fires this route
// daily across that whole window (28th-31st) and this check only lets the
// actual work run once that day is genuinely the last day of its month —
// every other firing in the window is a cheap no-op.
function isLastDayOfMonth(date: Date): boolean {
  const tomorrow = new Date(date);
  tomorrow.setUTCDate(date.getUTCDate() + 1);
  return tomorrow.getUTCDate() === 1;
}

export async function GET(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;

  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return new Response("Unauthorized", { status: 401 });
  }

  if (!isLastDayOfMonth(new Date())) {
    return Response.json({ success: true, skipped: "not the last day of the month" });
  }

  try {
    const [airbases, aircraft, weapons] = await Promise.all([
      runAirbaseDetailsRefresh(),
      runAircraftDetailsRefresh(),
      runWeaponDetailsRefresh(),
    ]);
    return Response.json({ success: true, result: { airbases, aircraft, weapons } });
  } catch (error) {
    return Response.json(
      { success: false, error: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}
