"use server";

import { getTranslations } from "next-intl/server";
import { revalidatePath } from "next/cache";

import { deletePrompt, getBotConnectionOr404, putPrompt, toFailure, type Prompt } from "./_shared";
import { getCurrentUser } from "@/lib/current-user";
import { writeAudit } from "@/lib/registry";

export type PromptResult = { ok: true; prompt: Prompt } | { ok: false; error: string };

export async function savePromptAction(botId: string, content: string): Promise<PromptResult> {
  if (!content.trim()) {
    const t = await getTranslations("Errors");
    return { ok: false, error: t("promptEmpty") };
  }
  try {
    const conn = await getBotConnectionOr404(botId);
    const prompt = await putPrompt(conn, content);
    const user = await getCurrentUser();
    await writeAudit({ botId, actor: user.email, action: "prompt.update", meta: { length: content.length } });
    revalidatePath(`/bots/${botId}/prompt`);
    return { ok: true, prompt };
  } catch (err) {
    return { ok: false, error: toFailure(err).message };
  }
}

export async function revertPromptAction(botId: string): Promise<PromptResult> {
  try {
    const conn = await getBotConnectionOr404(botId);
    const prompt = await deletePrompt(conn);
    const user = await getCurrentUser();
    await writeAudit({ botId, actor: user.email, action: "prompt.revert", meta: {} });
    revalidatePath(`/bots/${botId}/prompt`);
    return { ok: true, prompt };
  } catch (err) {
    return { ok: false, error: toFailure(err).message };
  }
}
