"use server";

import { getTranslations } from "next-intl/server";
import { revalidatePath } from "next/cache";

import {
  deleteSetting,
  getBotConnectionOr404,
  getSettings,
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

type Setting = SettingsResponse["settings"][number];

function valueMatchesType(setting: Setting, value: SettingValue): boolean {
  if (value === null) return false;
  switch (setting.type) {
    case "str":
      if (typeof value !== "string") return false;
      break;
    case "int":
      if (typeof value !== "number" || !Number.isInteger(value)) return false;
      break;
    case "float":
      if (typeof value !== "number" || !Number.isFinite(value)) return false;
      break;
    case "bool":
      if (typeof value !== "boolean") return false;
      break;
  }
  if (setting.choices && setting.choices.length > 0) {
    const ok =
      setting.type === "int" || setting.type === "float"
        ? setting.choices.some((c) => Number(c) === value)
        : setting.choices.includes(String(value));
    if (!ok) return false;
  }
  return true;
}

async function invalidInput(): Promise<{ ok: false; error: string }> {
  const t = await getTranslations("Errors");
  return { ok: false, error: t("invalidInput") };
}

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
    const current = await getSettings(conn);
    const byKey = new Map(current.settings.map((s) => [s.key, s]));
    // A <select> sends strings; coerce numeric choices back to numbers so the
    // bot receives the declared type.
    const normalized: Record<string, SettingValue> = {};
    for (const [key, value] of Object.entries(overrides)) {
      const setting = byKey.get(key);
      let v: SettingValue = value;
      if (setting && typeof value === "string") {
        if (setting.type === "int" && /^-?\d+$/.test(value.trim())) v = parseInt(value, 10);
        else if (setting.type === "float" && value.trim() !== "" && Number.isFinite(Number(value))) v = Number(value);
      }
      normalized[key] = v;
      if (!setting || setting.secret || !setting.hot || !valueMatchesType(setting, v)) {
        return invalidInput();
      }
    }
    const settings = await patchSettings(conn, normalized);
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
    const current = await getSettings(conn);
    const setting = current.settings.find((s) => s.key === key);
    if (!setting || setting.secret || !setting.hot) return invalidInput();
    const settings = await deleteSetting(conn, key);
    const user = await getCurrentUser();
    await writeAudit({ botId, actor: user.email, action: "settings.reset", meta: { key } });
    revalidatePath(`/bots/${botId}/settings`);
    return { ok: true, settings };
  } catch (err) {
    return { ok: false, error: toFailure(err).message };
  }
}
