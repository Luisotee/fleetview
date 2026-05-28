"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getCurrentUser } from "@/lib/current-user";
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

const channelSchema = z.enum(CHANNELS);

const baseSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  baseUrl: z.string().trim().url("Base URL must be a valid URL (https://…)"),
  channels: z.array(channelSchema).min(1, "Select at least one channel"),
  avatarColor: z.string().trim().optional(),
  description: z.string().trim().optional(),
});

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
  const raw = parseForm(formData);
  const parsed = baseSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  if (!raw.apiKey.trim()) {
    return { ok: false, error: "API key is required" };
  }

  try {
    const user = await getCurrentUser();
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
    return { ok: false, error: err instanceof Error ? err.message : "Failed to create bot" };
  }
}

export async function updateBotAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const id = String(formData.get("id") ?? "");
  if (!id) return { ok: false, error: "Missing bot id" };

  const raw = parseForm(formData);
  const parsed = baseSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  try {
    const user = await getCurrentUser();
    const reKeyed = raw.apiKey.trim().length > 0;
    const bot = await updateBot(id, {
      name: parsed.data.name,
      baseUrl: parsed.data.baseUrl,
      channels: parsed.data.channels,
      avatarColor: parsed.data.avatarColor,
      description: parsed.data.description ?? null,
      apiKey: reKeyed ? raw.apiKey.trim() : undefined,
    });
    if (!bot) return { ok: false, error: "Bot not found" };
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
    return { ok: false, error: err instanceof Error ? err.message : "Failed to update bot" };
  }
}

export async function deleteBotAction(id: string): Promise<ActionState> {
  if (!id) return { ok: false, error: "Missing bot id" };
  try {
    const user = await getCurrentUser();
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
    return { ok: false, error: err instanceof Error ? err.message : "Failed to delete bot" };
  }
}
