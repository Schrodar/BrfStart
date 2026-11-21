import { NextResponse } from "next/server";
import { getBoardData, getDisplayByToken } from "@/lib/data";
import { isEnabled } from "@/lib/site-settings";

/**
 * Innehållet till en trapphustavla. Skärmen skickar sin token som
 * "Authorization: Bearer <token>" och hämtar igen enligt styrelsens val
 * (varje timme eller en gång om dagen, aldrig nattetid).
 *
 * Allt som inte stämmer – saknad, okänd eller återkallad token – ger samma 404,
 * så att svaren inte avslöjar vilka skärmar som finns.
 */

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" } as const;

export async function GET(request: Request) {
  // Trapphustavlorna kan vara avstängda för föreningen (src/config/features.ts).
  // Samma 404 som en okänd token.
  if (!(await isEnabled("displays"))) {
    return new NextResponse("Hittades inte", { status: 404, headers: NO_STORE });
  }
  const auth = request.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  const display = await getDisplayByToken(token);
  if (!display) {
    return new NextResponse("Hittades inte", { status: 404, headers: NO_STORE });
  }

  const data = await getBoardData(display.building);
  return NextResponse.json(data, { headers: NO_STORE });
}
