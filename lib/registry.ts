import "server-only";

import { and, desc, eq, isNotNull, isNull } from "drizzle-orm";
import { cache } from "react";

import type { BotConnection, BotConnectionSnapshot } from "./bot-api";
import {
  CHANNELS,
  type Bot,
  type Channel,
  type PromptVersion,
  type PromptVersionAction,
  hasBaileys,
  isChannel,
} from "./bots-shared";
import { decryptSecret, encryptSecret } from "./crypto";
import { db } from "./db";
import {
  auditLog,
  bots,
  promptVersions,
  type BotRow,
  type NewAuditRow,
  type PromptVersionRow,
} from "./db/schema";

// Re-export the client-safe constants/types for server-side convenience.
export { CHANNELS, hasBaileys, isChannel };
export type { Bot, Channel, PromptVersion };

/** Map a registry row to the client-safe `Bot` shape (no key material). */
export function toClientBot(row: BotRow): Bot {
  return {
    id: row.id,
    name: row.name,
    baseUrl: row.baseUrl,
    channels: row.channels.filter(isChannel),
    avatarColor: row.avatarColor,
    description: row.description,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

// NOTE: listBots/getBot/getBotConnection are UNSCOPED — they ignore who is asking.
// App code (pages, actions, route handlers) must go through lib/access.ts
// (listVisibleBots / getVisibleBot / getAuthorizedConnection) instead.

export async function listBots(): Promise<Bot[]> {
  const rows = await db.select().from(bots).orderBy(desc(bots.createdAt));
  return rows.map(toClientBot);
}

export async function getBot(id: string): Promise<Bot | null> {
  const [row] = await db.select().from(bots).where(eq(bots.id, id)).limit(1);
  return row ? toClientBot(row) : null;
}

/**
 * Server-only: resolves base URL + decrypted API key for making bot-API calls.
 * Wrapped in React `cache()` so repeat calls for the same bot within a single
 * server render dedupe to one DB read + decrypt (e.g. the layout's status badge
 * and a tab page both resolving the same connection). Per-request scoped — server
 * actions and subsequent requests still get a fresh read.
 */
export const getBotConnection = cache(async (id: string): Promise<BotConnection | null> => {
  const [row] = await db.select().from(bots).where(eq(bots.id, id)).limit(1);
  if (!row) return null;
  const apiKey = decryptSecret({
    ciphertext: row.apiKeyCiphertext,
    iv: row.apiKeyIv,
    authTag: row.apiKeyAuthTag,
  });
  return { id: row.id, baseUrl: row.baseUrl, apiKey };
});

/**
 * Server-only: like `getBotConnection`, but also returns the encrypted columns
 * from the SAME row, for callers that later re-check "the bot is unchanged"
 * against the row reads (a separate query could disagree after a re-key).
 */
export const getBotConnectionSnapshot = cache(
  async (id: string): Promise<BotConnectionSnapshot | null> => {
    const [row] = await db.select().from(bots).where(eq(bots.id, id)).limit(1);
    if (!row) return null;
    const apiKey = decryptSecret({
      ciphertext: row.apiKeyCiphertext,
      iv: row.apiKeyIv,
      authTag: row.apiKeyAuthTag,
    });
    return {
      conn: { id: row.id, baseUrl: row.baseUrl, apiKey },
      fingerprint: {
        baseUrl: row.baseUrl,
        apiKeyCiphertext: row.apiKeyCiphertext,
        apiKeyIv: row.apiKeyIv,
        apiKeyAuthTag: row.apiKeyAuthTag,
      },
    };
  },
);

export type CreateBotInput = {
  name: string;
  baseUrl: string;
  apiKey: string;
  channels: Channel[];
  avatarColor?: string;
  description?: string | null;
  createdBy: string;
};

export async function createBot(input: CreateBotInput): Promise<Bot> {
  const enc = encryptSecret(input.apiKey);
  const [row] = await db
    .insert(bots)
    .values({
      name: input.name,
      baseUrl: input.baseUrl.replace(/\/+$/, ""),
      apiKeyCiphertext: enc.ciphertext,
      apiKeyIv: enc.iv,
      apiKeyAuthTag: enc.authTag,
      channels: input.channels,
      avatarColor: input.avatarColor ?? "#5b8cff",
      description: input.description ?? null,
      createdBy: input.createdBy,
    })
    .returning();
  return toClientBot(row);
}

export type UpdateBotInput = {
  name?: string;
  baseUrl?: string;
  channels?: Channel[];
  avatarColor?: string;
  description?: string | null;
  /** When provided, re-encrypts and replaces the stored API key. */
  apiKey?: string;
};

export async function updateBot(id: string, input: UpdateBotInput): Promise<Bot | null> {
  const patch: Partial<typeof bots.$inferInsert> = { updatedAt: new Date() };
  if (input.name !== undefined) patch.name = input.name;
  if (input.baseUrl !== undefined) patch.baseUrl = input.baseUrl.replace(/\/+$/, "");
  if (input.channels !== undefined) patch.channels = input.channels;
  if (input.avatarColor !== undefined) patch.avatarColor = input.avatarColor;
  if (input.description !== undefined) patch.description = input.description;
  if (input.apiKey !== undefined && input.apiKey !== "") {
    const enc = encryptSecret(input.apiKey);
    patch.apiKeyCiphertext = enc.ciphertext;
    patch.apiKeyIv = enc.iv;
    patch.apiKeyAuthTag = enc.authTag;
  }
  const [row] = await db.update(bots).set(patch).where(eq(bots.id, id)).returning();
  return row ? toClientBot(row) : null;
}

export async function deleteBot(id: string): Promise<void> {
  await db.delete(bots).where(eq(bots.id, id));
}

export async function writeAudit(entry: Omit<NewAuditRow, "id" | "createdAt">): Promise<void> {
  await db.insert(auditLog).values(entry);
}

// --- Prompt version history -------------------------------------------------

function toClientPromptVersion(row: PromptVersionRow): PromptVersion {
  return {
    id: row.id,
    botId: row.botId,
    version: row.version,
    content: row.content,
    isOverridden: row.isOverridden,
    action: row.action as PromptVersionAction,
    note: row.note,
    section: row.section,
    author: row.author,
    createdAt: row.createdAt.toISOString(),
  };
}

export type RecordPromptVersionInput = {
  botId: string;
  content: string;
  isOverridden: boolean;
  action: PromptVersionAction;
  note: string | null;
  /** Section key; omitted/null = a whole-prompt version. */
  section?: string | null;
  author: string;
};

/** True for a Postgres unique-violation (SQLSTATE 23505) from the Neon driver. */
function isUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  if ((err as { code?: unknown }).code === "23505") return true;
  const message = (err as { message?: unknown }).message;
  return typeof message === "string" && /duplicate key value|unique constraint/i.test(message);
}

/**
 * Append a prompt snapshot to the history. The per-bot `version` label is
 * `max + 1`; `UNIQUE(bot_id, version)` is the backstop, so a rare concurrent
 * double-save collides on insert — we recompute and retry a few times rather
 * than silently mint a duplicate version number.
 */
export async function recordPromptVersion(input: RecordPromptVersionInput): Promise<PromptVersion> {
  for (let attempt = 0; ; attempt++) {
    const [latest] = await db
      .select({ version: promptVersions.version })
      .from(promptVersions)
      .where(eq(promptVersions.botId, input.botId))
      .orderBy(desc(promptVersions.version))
      .limit(1);
    const nextVersion = (latest?.version ?? 0) + 1;
    try {
      const [row] = await db
        .insert(promptVersions)
        .values({
          botId: input.botId,
          version: nextVersion,
          content: input.content,
          isOverridden: input.isOverridden,
          action: input.action,
          note: input.note,
          section: input.section ?? null,
          author: input.author,
        })
        .returning();
      return toClientPromptVersion(row);
    } catch (err) {
      if (isUniqueViolation(err) && attempt < 4) continue;
      throw err;
    }
  }
}

/**
 * Most-recent-first history for a bot (capped — admin tool, not an archive). `whole` lists
 * the legacy whole-prompt versions (section IS NULL, every row from before sections);
 * `sections` lists every section's versions in one query, which the editor splits by key.
 */
export async function listPromptVersions(
  botId: string,
  scope: "whole" | "sections" = "whole",
  limit = scope === "whole" ? 50 : 200,
): Promise<PromptVersion[]> {
  const rows = await db
    .select()
    .from(promptVersions)
    .where(
      and(
        eq(promptVersions.botId, botId),
        scope === "whole" ? isNull(promptVersions.section) : isNotNull(promptVersions.section),
      ),
    )
    .orderBy(desc(promptVersions.version))
    .limit(limit);
  return rows.map(toClientPromptVersion);
}

/** Server-only read used by restore (needs `content` + `isOverridden`). */
export async function getPromptVersion(botId: string, versionId: string): Promise<PromptVersionRow | null> {
  const [row] = await db
    .select()
    .from(promptVersions)
    .where(eq(promptVersions.id, versionId))
    .limit(1);
  if (!row || row.botId !== botId) return null;
  return row;
}
