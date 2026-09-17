import { NextResponse } from "next/server";
import QRCode from "qrcode";

import { getWhatsappQr } from "@/lib/bot-api";
import { getAuthorizedConnection } from "@/lib/access";
import { getCurrentUserOrNull } from "@/lib/current-user";

export const dynamic = "force-dynamic";

/**
 * Server-side QR proxy. Polled by the Connection tab. The raw pairing payload is
 * NEVER returned to the browser, logged, or placed in a URL — we render it into an
 * SVG image here and return only that. Other states pass through their status.
 *
 * Authorization mirrors app/(app)/bots/[botId]/connection/: a session is required, and the
 * bot must be one the user may reach (admins: every bot; members: their `bot_access` grants —
 * see lib/access.ts). No access answers 404, same as an unknown bot, so ids don't leak.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ botId: string }> }) {
  // Load-bearing: app/api/* sits outside the (app) layout's session gate and there is no
  // middleware, so without this the pairing QR is served to anyone who knows a bot id.
  const user = await getCurrentUserOrNull();
  if (!user) {
    return NextResponse.json({ status: "unavailable", connected: false }, { status: 401 });
  }

  const { botId } = await params;
  const conn = await getAuthorizedConnection(botId);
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
