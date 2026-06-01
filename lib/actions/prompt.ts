"use server";

import { getTranslations } from "next-intl/server";
import { revalidatePath } from "next/cache";

import { deletePrompt, getBotConnectionOr404, putPrompt, toFailure, type Prompt } from "./_shared";
import { getCurrentUser } from "@/lib/current-user";
import { getPromptVersion, recordPromptVersion, writeAudit } from "@/lib/registry";
import type { PromptVersion } from "@/lib/bots-shared";

/** Cap free-text notes so the history list stays readable and the column bounded. */
const NOTE_MAX = 200;

function cleanNote(note: string | undefined | null): string | null {
  const trimmed = note?.trim();
  return trimmed ? trimmed.slice(0, NOTE_MAX) : null;
}

export type PromptResult =
  | { ok: true; prompt: Prompt; version: PromptVersion }
  | { ok: false; error: string };

export async function savePromptAction(botId: string, content: string, note?: string): Promise<PromptResult> {
  if (!content.trim()) {
    const t = await getTranslations("Errors");
    return { ok: false, error: t("promptEmpty") };
  }
  try {
    const conn = await getBotConnectionOr404(botId);
    const prompt = await putPrompt(conn, content);
    const user = await getCurrentUser();
    const version = await recordPromptVersion({
      botId,
      content: prompt.content,
      isOverridden: prompt.is_overridden,
      action: "save",
      note: cleanNote(note),
      author: user.email,
    });
    await writeAudit({
      botId,
      actor: user.email,
      action: "prompt.update",
      meta: { length: content.length, version: version.version },
    });
    revalidatePath(`/bots/${botId}/prompt`);
    return { ok: true, prompt, version };
  } catch (err) {
    return { ok: false, error: toFailure(err).message };
  }
}

export async function revertPromptAction(botId: string): Promise<PromptResult> {
  try {
    const conn = await getBotConnectionOr404(botId);
    const prompt = await deletePrompt(conn);
    const user = await getCurrentUser();
    const version = await recordPromptVersion({
      botId,
      content: prompt.content,
      isOverridden: prompt.is_overridden,
      action: "revert",
      note: null,
      author: user.email,
    });
    await writeAudit({
      botId,
      actor: user.email,
      action: "prompt.revert",
      meta: { version: version.version },
    });
    revalidatePath(`/bots/${botId}/prompt`);
    return { ok: true, prompt, version };
  } catch (err) {
    return { ok: false, error: toFailure(err).message };
  }
}

/**
 * Re-apply an earlier snapshot. An overridden version is pushed back with
 * `putPrompt`; a default snapshot (`is_overridden === false`) reverts to the
 * deployment default via `deletePrompt`. Either way a fresh `restore` version is
 * appended so the timeline stays append-only and the newest row equals the live prompt.
 */
export async function restorePromptVersionAction(botId: string, versionId: string): Promise<PromptResult> {
  const t = await getTranslations("Errors");
  try {
    const conn = await getBotConnectionOr404(botId);
    const source = await getPromptVersion(botId, versionId);
    if (!source) return { ok: false, error: t("versionNotFound") };

    const prompt = source.isOverridden ? await putPrompt(conn, source.content) : await deletePrompt(conn);
    const user = await getCurrentUser();
    const version = await recordPromptVersion({
      botId,
      content: prompt.content,
      isOverridden: prompt.is_overridden,
      action: "restore",
      // Provenance lives in the audit log (meta.from) and the "Restored" badge;
      // keep the free-text note slot for genuine user notes.
      note: null,
      author: user.email,
    });
    await writeAudit({
      botId,
      actor: user.email,
      action: "prompt.restore",
      meta: { from: source.version, version: version.version },
    });
    revalidatePath(`/bots/${botId}/prompt`);
    return { ok: true, prompt, version };
  } catch (err) {
    return { ok: false, error: toFailure(err).message };
  }
}
