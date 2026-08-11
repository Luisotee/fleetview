import { NextResponse } from "next/server";

import { getKbDocuments } from "@/lib/bot-api";
import { getCurrentUserOrNull } from "@/lib/current-user";
import { getBotConnection } from "@/lib/registry";

export const dynamic = "force-dynamic";

/**
 * Lightweight document-list proxy, polled by the Knowledge tab while anything is
 * queued/pending/processing.
 *
 * Deliberately NOT router.refresh(): that re-renders the whole tree from the root, so every
 * tick would repeat the layout's DB read and AES key decrypt on top of this endpoint's own
 * call, purely to redraw chrome that hasn't changed. (The layout's /health call is itself
 * free — it is @limiter.exempt on every deployment — so the cost is the render, not the
 * health check.) The document-list endpoint carries the bot's default 30/min per-IP limit,
 * keyed per URL path; blowing it 429s the list and blanks the page behind ApiErrorCard.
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
  } catch (err) {
    // Transport fault / 429 / contract drift: tell the poller to skip this tick and keep the
    // last good list rather than blanking the table. Logged rather than swallowed — this
    // feature exists partly because of contract drift, so a silent catch here would make the
    // next drift invisible.
    console.error(`kb poll: /knowledge-base/documents failed for bot ${botId}`, err);
    return NextResponse.json({ error: "unavailable" }, { status: 503 });
  }
}
