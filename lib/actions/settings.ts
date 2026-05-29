"use server";

import { getTranslations } from "next-intl/server";
import { revalidatePath } from "next/cache";

import {
  deleteSetting,
  getBotConnectionOr404,
  patchSettings,
  toFailure,
  type SettingValue,
  type SettingsResponse,
} from "./_shared";
import { getCurrentUser } from "@/lib/current-user";
import { writeAudit } from "@/lib/registry";

export type SettingsResult =
  | { ok: true; settings: SettingsResponse }
  | { ok: false; error: string };

export async function patchSettingsAction(
  botId: string,
  overrides: Record<string, SettingValue>,
): Promise<SettingsResult> {
  if (Object.keys(overrides).length === 0) {
    const t = await getTranslations("Errors");
    return { ok: false, error: t("noChanges") };
  }
  try {
    const conn = await getBotConnectionOr404(botId);
    const settings = await patchSettings(conn, overrides);
    const user = await getCurrentUser();
    await writeAudit({
      botId,
      actor: user.email,
      action: "settings.patch",
      meta: { keys: Object.keys(overrides) },
    });
    revalidatePath(`/bots/${botId}/settings`);
    return { ok: true, settings };
  } catch (err) {
    return { ok: false, error: toFailure(err).message };
  }
}

export async function resetSettingAction(botId: string, key: string): Promise<SettingsResult> {
  try {
    const conn = await getBotConnectionOr404(botId);
    const settings = await deleteSetting(conn, key);
    const user = await getCurrentUser();
    await writeAudit({ botId, actor: user.email, action: "settings.reset", meta: { key } });
    revalidatePath(`/bots/${botId}/settings`);
    return { ok: true, settings };
  } catch (err) {
    return { ok: false, error: toFailure(err).message };
  }
}
