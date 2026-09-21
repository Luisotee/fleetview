"use server";

import { getTranslations } from "next-intl/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireAdmin } from "@/lib/current-user";
import {
  CHANNELS,
  createBot,
  deleteBot,
  getBot,
  updateBot,
  writeAudit,
  type Channel,
} from "@/lib/registry";

export type ActionState = { ok: boolean; error?: string };

// Translations resolver for the "Errors" namespace, used to localize the
// user-facing error strings these actions return.
type ErrorT = Awaited<ReturnType<typeof getTranslations<"Errors">>>;

const channelSchema = z.enum(CHANNELS);

// Every Zod `.message` in this file MUST be a key under the "Errors" namespace:
// it is passed straight to `t()` (see firstError), so a free-text message would
// render as a missing key. The action resolves the key once it knows the locale.
const baseSchema = z.object({
  name: z.string().trim().min(1, "nameRequired"),
  baseUrl: z.string().trim().url("baseUrlInvalid"),
  channels: z.array(channelSchema).min(1, "channelRequired"),
  avatarColor: z.string().trim().optional(),
  description: z.string().trim().optional(),
});

// Guards throw "forbidden"/"unauthenticated" (Errors keys); anything else is surfaced verbatim.
function errMsg(err: unknown, t: ErrorT, fallback: Parameters<ErrorT>[0]): string {
  if (err instanceof Error) {
    if (err.message === "forbidden" || err.message === "unauthenticated") {
      return t(err.message as Parameters<ErrorT>[0]);
    }
    return err.message;
  }
  return t(fallback);
}

/** Resolve the first Zod issue's message (a key) to a localized string. */
function firstError(t: ErrorT, parsed: z.ZodError): string {
  const key = parsed.issues[0]?.message ?? "invalidInput";
  return t(key as Parameters<ErrorT>[0]);
}

function parseForm(formData: FormData) {
  return {
    name: String(formData.get("name") ?? ""),
    baseUrl: String(formData.get("baseUrl") ?? ""),
    channels: formData.getAll("channels").map(String) as Channel[],
    avatarColor: formData.get("avatarColor") ? String(formData.get("avatarColor")) : undefined,
    description: formData.get("description") ? String(formData.get("description")) : undefined,
    apiKey: formData.get("apiKey") ? String(formData.get("apiKey")) : "",
  };
}

export async function createBotAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const t = await getTranslations("Errors");
  const raw = parseForm(formData);
  const parsed = baseSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: firstError(t, parsed.error) };
  }
  if (!raw.apiKey.trim()) {
    return { ok: false, error: t("apiKeyRequired") };
  }

  try {
    // Registry changes (connect, edit/re-key, remove) are admin-only.
    const user = await requireAdmin();
    const bot = await createBot({
      name: parsed.data.name,
      baseUrl: parsed.data.baseUrl,
      apiKey: raw.apiKey.trim(),
      channels: parsed.data.channels,
      avatarColor: parsed.data.avatarColor,
      description: parsed.data.description ?? null,
      createdBy: user.email,
    });
    await writeAudit({
      botId: bot.id,
      actor: user.email,
      action: "bot.create",
      meta: { name: bot.name, baseUrl: bot.baseUrl, channels: bot.channels },
    });
    revalidatePath("/");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errMsg(err, t, "createFailed") };
  }
}

export async function updateBotAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const t = await getTranslations("Errors");
  const id = String(formData.get("id") ?? "");
  if (!id) return { ok: false, error: t("missingBotId") };

  const raw = parseForm(formData);
  const parsed = baseSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: firstError(t, parsed.error) };
  }

  try {
    // Registry changes (connect, edit/re-key, remove) are admin-only.
    const user = await requireAdmin();
    const reKeyed = raw.apiKey.trim().length > 0;
    const bot = await updateBot(id, {
      name: parsed.data.name,
      baseUrl: parsed.data.baseUrl,
      channels: parsed.data.channels,
      avatarColor: parsed.data.avatarColor,
      description: parsed.data.description ?? null,
      apiKey: reKeyed ? raw.apiKey.trim() : undefined,
    });
    if (!bot) return { ok: false, error: t("botNotFound") };
    await writeAudit({
      botId: bot.id,
      actor: user.email,
      action: reKeyed ? "bot.update+rekey" : "bot.update",
      meta: { name: bot.name, baseUrl: bot.baseUrl, channels: bot.channels, reKeyed },
    });
    revalidatePath("/");
    revalidatePath(`/bots/${id}`);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errMsg(err, t, "updateFailed") };
  }
}

export async function deleteBotAction(id: string): Promise<ActionState> {
  const t = await getTranslations("Errors");
  if (!id) return { ok: false, error: t("missingBotId") };
  try {
    // Registry changes (connect, edit/re-key, remove) are admin-only.
    const user = await requireAdmin();
    const bot = await getBot(id);
    await deleteBot(id);
    await writeAudit({
      botId: null,
      actor: user.email,
      action: "bot.delete",
      meta: { id, name: bot?.name },
    });
    revalidatePath("/");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errMsg(err, t, "deleteFailed") };
  }
}
