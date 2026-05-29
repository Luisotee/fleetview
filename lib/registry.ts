import "server-only";

import { desc, eq } from "drizzle-orm";
import { cache } from "react";

import type { BotConnection } from "./bot-api";
import { CHANNELS, type Bot, type Channel, hasBaileys, isChannel } from "./bots-shared";
import { decryptSecret, encryptSecret } from "./crypto";
import { db } from "./db";
import { auditLog, bots, type BotRow, type NewAuditRow } from "./db/schema";

// Re-export the client-safe constants/types for server-side convenience.
export { CHANNELS, hasBaileys, isChannel };
export type { Bot, Channel };

function toClientBot(row: BotRow): Bot {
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
