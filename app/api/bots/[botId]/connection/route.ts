import { NextResponse } from "next/server";
import QRCode from "qrcode";

import { getWhatsappQr } from "@/lib/bot-api";
import { getBotConnection } from "@/lib/registry";

export const dynamic = "force-dynamic";

/**
 * Server-side QR proxy. Polled by the Connection tab. The raw pairing payload is
 * NEVER returned to the browser, logged, or placed in a URL — we render it into an
 * SVG image here and return only that. Other states pass through their status.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ botId: string }> }) {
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
