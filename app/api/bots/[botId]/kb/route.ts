import { NextResponse } from "next/server";

import { getKbDocuments } from "@/lib/bot-api";
import { getCurrentUserOrNull } from "@/lib/current-user";
import { getBotConnection } from "@/lib/registry";

export const dynamic = "force-dynamic";

/**
 * Lightweight document-list proxy, polled by the Knowledge tab while anything is
 * queued/pending/processing.
 *
 * Deliberately NOT router.refresh(): that re-renders the bot layout too, which does its
 * own /health round-trip, so each tick would cost 2-3 requests against the bot's 30/min
 * per-IP global limit (its SlowAPI middleware applies default_limits to every route,
 * including the document-list endpoint itself). Blowing that budget 429s the list and
 * blanks the page behind ApiErrorCard.
 *
 * The API key stays server-side; only the already-schema-validated document rows, which
 * carry no key material, are serialized.
 *
 * NOTE: app/api/* sits outside the (app) session gate and there is no middleware, so the
 * session check here is load-bearing.
 *
 * Authorization is session-only by design, and that is the complete boundary: FleetView
 * is a single-org control plane whose whole point is a shared fleet view. `bots` has no
 * owner column (`createdBy` is an audit field, not an ACL), listBots/getBot are unscoped,
 * and every bot tab already renders to any signed-in member. This route deliberately
 * mirrors app/(app)/bots/[botId]/knowledge/page.tsx and exposes a strict subset of what
 * that page shows the same user — so there is no per-user ownership check to add here.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ botId: string }> }) {
  const user = await getCurrentUserOrNull();
  if (!user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });

  const { botId } = await params;
  const conn = await getBotConnection(botId);
  if (!conn) return NextResponse.json({ error: "not found" }, { status: 404 });

  try {
    const data = await getKbDocuments(conn, { limit: 100, offset: 0 });
    return NextResponse.json(
      { documents: data.documents, total: data.total },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    // Transport fault / 429 / contract drift: tell the poller to skip this tick and keep
    // the last good list rather than blanking the table.
    return NextResponse.json({ error: "unavailable" }, { status: 503 });
  }
}
