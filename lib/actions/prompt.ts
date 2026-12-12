"use server";

import { getTranslations } from "next-intl/server";
import { revalidatePath } from "next/cache";

import { z } from "zod";

import { deletePrompt, getBotConnectionOr404, putPrompt, toFailure, type Prompt } from "./_shared";
import {
  PROMPT_SECTION_MAX,
  PromptChatSchema,
  PromptSurfaceSchema,
  deletePromptSection,
  getEffectivePrompt,
  getPrompt,
  getPromptSections,
  putPromptSection,
  type EffectivePrompt,
  type PromptSections,
} from "@/lib/bot-api";
import { getCurrentUser } from "@/lib/current-user";
import { getPromptVersion, recordPromptVersion, writeAudit } from "@/lib/registry";
import type { PromptVersion, PromptVersionAction } from "@/lib/bots-shared";
import { wholeOverrideActive } from "@/lib/prompt-shared";

/** Cap free-text notes so the history list stays readable and the column bounded. */
const NOTE_MAX = 200;

/**
 * Whole-prompt override cap. The bot's own `UpdatePromptRequest.content` is
 * `max_length=100_000` (ai-boilerplate `schemas.py`), so reject locally instead
 * of paying a round trip for a 422. Same number as a section, different rule.
 */
const WHOLE_PROMPT_MAX = 100_000;

function cleanNote(note: string | undefined | null): string | null {
  const trimmed = note?.trim();
  return trimmed ? trimmed.slice(0, NOTE_MAX) : null;
}

export type PromptResult =
  | {
      ok: true;
      prompt: Prompt;
      version: PromptVersion;
      /**
       * Restore of a default snapshot on a sections-aware bot: clearing the whole override
       * leaves these section overrides applied, so the result isn't the old default text.
       */
      sectionsKept?: number;
    }
  | { ok: false; error: string };

async function savePromptActionInner(botId: string, content: string, note?: string): Promise<PromptResult> {
  const t0 = await getTranslations("Errors");
  if (!content.trim()) return { ok: false, error: t0("promptEmpty") };
  if (content.length > WHOLE_PROMPT_MAX) return { ok: false, error: t0("promptTooLarge") };
  try {
    const conn = await getBotConnectionOr404(botId);
    const prompt = await putPrompt(conn, content);
    const user = await getCurrentUser();
    const version = await recordPromptVersion({
      botId,
      content: prompt.content,
      isOverridden: wholeOverrideActive(prompt),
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

async function revertPromptActionInner(botId: string): Promise<PromptResult> {
  try {
    const conn = await getBotConnectionOr404(botId);
    const prompt = await deletePrompt(conn);
    const user = await getCurrentUser();
    const version = await recordPromptVersion({
      botId,
      content: prompt.content,
      isOverridden: wholeOverrideActive(prompt),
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
 * On a sections-aware bot `deletePrompt` clears only the whole override; section overrides
 * stay, and `sectionsKept` says how many so the UI doesn't claim a full restore.
 */
async function restorePromptVersionActionInner(botId: string, versionId: string): Promise<PromptResult> {
  const t = await getTranslations("Errors");
  if (!z.string().uuid().safeParse(versionId).success) return { ok: false, error: t("invalidInput") };
  try {
    const conn = await getBotConnectionOr404(botId);
    const source = await getPromptVersion(botId, versionId);
    // A section snapshot is restored by restoreSectionVersionAction, never as the whole prompt.
    if (!source || source.section) return { ok: false, error: t("versionNotFound") };
    if (source.isOverridden && source.content.length > WHOLE_PROMPT_MAX) return { ok: false, error: t("promptTooLarge") };

    const prompt = source.isOverridden ? await putPrompt(conn, source.content) : await deletePrompt(conn);
    const user = await getCurrentUser();
    const version = await recordPromptVersion({
      botId,
      content: prompt.content,
      isOverridden: wholeOverrideActive(prompt),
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
    const sectionsKept = source.isOverridden ? 0 : (prompt.sections_overridden ?? 0);
    return { ok: true, prompt, version, ...(sectionsKept > 0 ? { sectionsKept } : {}) };
  } catch (err) {
    return { ok: false, error: toFailure(err).message };
  }
}

// ── Prompt sections (bots with /admin/prompt/sections) ───────────────────────

const SectionKeySchema = z.string().regex(/^[a-z0-9_]{1,64}$/);
const SaveSectionSchema = z.object({
  key: SectionKeySchema,
  content: z.string().max(PROMPT_SECTION_MAX),
  baseHash: z.string().regex(/^[0-9a-f]{8,128}$/i),
  note: z.string().max(NOTE_MAX * 2).optional(),
});
const EffectiveQuerySchema = z.object({
  chat: PromptChatSchema,
  surface: PromptSurfaceSchema,
  jid: z.string().trim().min(1).max(200).optional(),
});

export type SectionResult =
  | { ok: true; sections: PromptSections; version: PromptVersion }
  | {
      ok: false;
      error: string;
      /** The code default changed since the editor loaded (409): the fresh sections to diff against. */
      conflict?: PromptSections;
    };

/** Snapshot one section after a change: its override, or its default when none is applied. */
async function recordSectionVersion(
  botId: string,
  sections: PromptSections,
  key: string,
  action: PromptVersionAction,
  note: string | null,
): Promise<PromptVersion> {
  const section = sections.sections.find((s) => s.key === key);
  const user = await getCurrentUser();
  return recordPromptVersion({
    botId,
    section: key,
    content: section ? (section.override ?? section.default) : "",
    isOverridden: section?.override != null,
    action,
    note,
    author: user.email,
  });
}

async function conflictResult(botId: string, err: unknown): Promise<SectionResult> {
  const failure = toFailure(err);
  if (failure.kind === "http" && failure.status === 409) {
    try {
      const conn = await getBotConnectionOr404(botId);
      return { ok: false, error: failure.message, conflict: await getPromptSections(conn) };
    } catch {
      // Fall through: report the 409 itself; the editor reloads on its own.
    }
  }
  return { ok: false, error: failure.message };
}

async function saveSectionActionInner(botId: string, input: unknown): Promise<SectionResult> {
  const parsed = SaveSectionSchema.safeParse(input);
  if (!parsed.success) {
    const t = await getTranslations("Errors");
    return { ok: false, error: t("invalidInput") };
  }
  const { key, content, baseHash, note } = parsed.data;
  try {
    const conn = await getBotConnectionOr404(botId);
    const sections = await putPromptSection(conn, key, { content, base_hash: baseHash });
    const version = await recordSectionVersion(botId, sections, key, "save", cleanNote(note));
    const user = await getCurrentUser();
    await writeAudit({
      botId,
      actor: user.email,
      action: "prompt.section.update",
      meta: { section: key, length: content.length, version: version.version },
    });
    revalidatePath(`/bots/${botId}/prompt`);
    return { ok: true, sections, version };
  } catch (err) {
    return conflictResult(botId, err);
  }
}

async function resetSectionActionInner(botId: string, key: string): Promise<SectionResult> {
  if (!SectionKeySchema.safeParse(key).success) {
    const t = await getTranslations("Errors");
    return { ok: false, error: t("invalidInput") };
  }
  try {
    const conn = await getBotConnectionOr404(botId);
    const sections = await deletePromptSection(conn, key);
    const version = await recordSectionVersion(botId, sections, key, "revert", null);
    const user = await getCurrentUser();
    await writeAudit({
      botId,
      actor: user.email,
      action: "prompt.section.reset",
      meta: { section: key, version: version.version },
    });
    revalidatePath(`/bots/${botId}/prompt`);
    return { ok: true, sections, version };
  } catch (err) {
    return { ok: false, error: toFailure(err).message };
  }
}

/**
 * Re-apply an earlier section snapshot on top of the CURRENT code default: an overridden
 * snapshot is PUT with today's `default_hash` (so it can't be refused as stale), a default
 * snapshot is a DELETE. Recorded as a fresh `restore` version, like the whole-prompt restore.
 */
async function restoreSectionVersionActionInner(botId: string, versionId: string): Promise<SectionResult> {
  const t = await getTranslations("Errors");
  if (!z.string().uuid().safeParse(versionId).success) return { ok: false, error: t("invalidInput") };
  try {
    const conn = await getBotConnectionOr404(botId);
    const source = await getPromptVersion(botId, versionId);
    if (!source || !source.section) return { ok: false, error: t("versionNotFound") };
    const key = source.section;
    let sections: PromptSections;
    if (source.isOverridden) {
      const current = (await getPromptSections(conn)).sections.find((s) => s.key === key);
      if (!current) return { ok: false, error: t("sectionNotFound") };
      // The code no longer has this section: the bot 404s a PUT to its key.
      if (current.orphan) return { ok: false, error: t("sectionOrphan") };
      sections = await putPromptSection(conn, key, { content: source.content, base_hash: current.default_hash });
    } else {
      sections = await deletePromptSection(conn, key);
    }
    const version = await recordSectionVersion(botId, sections, key, "restore", null);
    const user = await getCurrentUser();
    await writeAudit({
      botId,
      actor: user.email,
      action: "prompt.section.restore",
      meta: { section: key, from: source.version, version: version.version },
    });
    revalidatePath(`/bots/${botId}/prompt`);
    return { ok: true, sections, version };
  } catch (err) {
    return conflictResult(botId, err);
  }
}

// ── Reads (no audit) ──────────────────────────────────────────────────────────

export type SectionsReadResult = { ok: true; sections: PromptSections } | { ok: false; error: string };

export async function getPromptSectionsAction(botId: string): Promise<SectionsReadResult> {
  try {
    const conn = await getBotConnectionOr404(botId);
    return { ok: true, sections: await getPromptSections(conn) };
  } catch (err) {
    return { ok: false, error: toFailure(err).message };
  }
}

export type EffectiveResult =
  | { ok: true; effective: EffectivePrompt }
  | {
      ok: false;
      error: string;
      /** 404 for a query with a jid: the route exists (the page checked), so the user is unknown. */
      unknownUser?: boolean;
      /** 422 for a sample (no jid): the bot has no such chat on that surface (e.g. no Telegram). */
      unavailable?: boolean;
    };

export async function getEffectivePromptAction(botId: string, input: unknown): Promise<EffectiveResult> {
  const t = await getTranslations("Errors");
  const parsed = EffectiveQuerySchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: t("invalidInput") };
  try {
    const conn = await getBotConnectionOr404(botId);
    return { ok: true, effective: await getEffectivePrompt(conn, parsed.data) };
  } catch (err) {
    const failure = toFailure(err);
    if (parsed.data.jid && failure.kind === "http" && failure.status === 404) {
      return { ok: false, error: t("userNotFound"), unknownUser: true };
    }
    if (!parsed.data.jid && failure.kind === "http" && failure.status === 422) {
      return { ok: false, error: failure.message, unavailable: true };
    }
    return { ok: false, error: failure.message };
  }
}

export type PromptReadResult = { ok: true; prompt: Prompt } | { ok: false; error: string };

/** The legacy whole-prompt view of the bot, re-read after a section change (sections change its content). */
export async function getPromptAction(botId: string): Promise<PromptReadResult> {
  try {
    const conn = await getBotConnectionOr404(botId);
    return { ok: true, prompt: await getPrompt(conn) };
  } catch (err) {
    return { ok: false, error: toFailure(err).message };
  }
}

// Per-bot in-process serialization for prompt mutations, so the bot write,
// version snapshot and audit row for one bot cannot interleave with another.
const promptLocks = new Map<string, Promise<void>>();
async function withBotLock<T>(botId: string, fn: () => Promise<T>): Promise<T> {
  const prev = promptLocks.get(botId) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => { release = resolve; });
  const chained = prev.then(() => current);
  promptLocks.set(botId, chained);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (promptLocks.get(botId) === chained) promptLocks.delete(botId);
  }
}

export async function savePromptAction(...args: Parameters<typeof savePromptActionInner>): ReturnType<typeof savePromptActionInner> {
  return withBotLock(args[0], () => savePromptActionInner(...args));
}
export async function revertPromptAction(...args: Parameters<typeof revertPromptActionInner>): ReturnType<typeof revertPromptActionInner> {
  return withBotLock(args[0], () => revertPromptActionInner(...args));
}
export async function restorePromptVersionAction(...args: Parameters<typeof restorePromptVersionActionInner>): ReturnType<typeof restorePromptVersionActionInner> {
  return withBotLock(args[0], () => restorePromptVersionActionInner(...args));
}
export async function saveSectionAction(...args: Parameters<typeof saveSectionActionInner>): ReturnType<typeof saveSectionActionInner> {
  return withBotLock(args[0], () => saveSectionActionInner(...args));
}
export async function resetSectionAction(...args: Parameters<typeof resetSectionActionInner>): ReturnType<typeof resetSectionActionInner> {
  return withBotLock(args[0], () => resetSectionActionInner(...args));
}
export async function restoreSectionVersionAction(...args: Parameters<typeof restoreSectionVersionActionInner>): ReturnType<typeof restoreSectionVersionActionInner> {
  return withBotLock(args[0], () => restoreSectionVersionActionInner(...args));
}
