"use server";

import { getTranslations } from "next-intl/server";
import { revalidatePath } from "next/cache";

import { getBotConnectionOr404, logoutWhatsapp, toFailure } from "./_shared";
import { getCurrentUser } from "@/lib/current-user";
import { writeAudit } from "@/lib/registry";

export type ConnectionActionState = { ok: true } | { ok: false; error: string };

/**
 * Force the bot's Baileys WhatsApp session to log out and re-pair. The bot asks
 * WhatsApp to unlink the device, clears its stored creds, and re-initialises so a
 * fresh QR is issued; the Connection panel's poll then picks up the new `qr` state.
 * Let the boundary throw and map it to a friendly message (no key/QR ever surfaces).
 */
export async function logoutWhatsappAction(botId: string): Promise<ConnectionActionState> {
  if (!botId?.trim()) {
    const t = await getTranslations("Errors");
    return { ok: false, error: t("missingBotId") };
  }
  try {
    const conn = await getBotConnectionOr404(botId);
    await logoutWhatsapp(conn);
    const user = await getCurrentUser();
    await writeAudit({
      botId,
      actor: user.email,
      action: "whatsapp.logout",
      meta: {},
    });
    revalidatePath(`/bots/${botId}/connection`);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: toFailure(err).message };
  }
}
