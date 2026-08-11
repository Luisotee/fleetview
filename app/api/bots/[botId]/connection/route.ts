import { NextResponse } from "next/server";
import QRCode from "qrcode";

import { getWhatsappQr } from "@/lib/bot-api";
import { getCurrentUserOrNull } from "@/lib/current-user";
import { getBotConnection } from "@/lib/registry";

export const dynamic = "force-dynamic";

/**
 * Server-side QR proxy. Polled by the Connection tab. The raw pairing payload is
 * NEVER returned to the browser, logged, or placed in a URL — we render it into an
 * SVG image here and return only that. Other states pass through their status.
 *
 * Authorization is session-only by design, and that is the complete boundary: FleetView is a
 * single-org control plane whose whole point is a shared fleet view. `bots` has no owner
 * column (`createdBy` is an audit field, not an ACL), listBots/getBot are unscoped, and the
 * Connection tab already lets any signed-in member pair any bot. This route mirrors
 * app/(app)/bots/[botId]/connection/ and exposes nothing that page doesn't — so there is no
 * per-user ownership check to add here, only the authentication one below.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ botId: string }> }) {
  // Load-bearing: app/api/* sits outside the (app) layout's session gate and there is no
  // middleware, so without this the pairing QR is served to anyone who knows a bot id.
  const user = await getCurrentUserOrNull();
  if (!user) {
    return NextResponse.json({ status: "unavailable", connected: false }, { status: 401 });
  }

  const { botId } = await params;
  const conn = await getBotConnection(botId);
  if (!conn) {
    return NextResponse.json({ status: "unavailable", connected: false }, { status: 404 });
  }

  try {
    const qr = await getWhatsappQr(conn);
    let qrSvg: string | undefined;
    if (qr.status === "qr" && qr.qr) {
      qrSvg = await QRCode.toString(qr.qr, {
        type: "svg",
        margin: 1,
        width: 222,
        color: { dark: "#0b0d11", light: "#ffffff" },
      });
    }
    return NextResponse.json(
      {
        status: qr.status,
        connected: qr.connected,
        qr_generated_at: qr.qr_generated_at,
        qrSvg,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    // Transport fault talking to the bot — surface as reconnecting; keep polling.
    return NextResponse.json({ status: "disconnected", connected: false }, { status: 200 });
  }
}
