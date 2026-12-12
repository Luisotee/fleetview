import "server-only";

import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { cache } from "react";

import type { BotConnection, BotConnectionSnapshot } from "./bot-api";
import type { Bot } from "./bots-shared";
import { getCurrentUserOrNull, type CurrentUser } from "./current-user";
import { db } from "./db";
import { botAccess, bots } from "./db/schema";
import { getBot, getBotConnection, getBotConnectionSnapshot, listBots, toClientBot } from "./registry";

/**
 * The ONE place that decides which bots a user can reach. Admins reach every
 * bot; members reach only the bots granted to them in `bot_access`. Pages,
 * Server Actions, and route handlers resolve bots through here — never through
 * the unscoped registry getters — so a key is never decrypted for a user who
 * can't access that bot. No access and "doesn't exist" both read as null, so
 * bot ids don't leak.
 */

function isAdmin(user: CurrentUser): boolean {
  return user.role === "admin";
}

/** Whether the user may reach the bot. Cached per render (user id + bot id). */
const hasGrant = cache(async (userId: string, botId: string): Promise<boolean> => {
  const [row] = await db
    .select({ botId: botAccess.botId })
    .from(botAccess)
    .where(and(eq(botAccess.userId, userId), eq(botAccess.botId, botId)))
    .limit(1);
  return Boolean(row);
});

export async function canAccessBot(user: CurrentUser, botId: string): Promise<boolean> {
  if (isAdmin(user)) return true;
  return hasGrant(user.id, botId);
}

/** Bots the signed-in user can see, newest first. Empty when signed out. */
export async function listVisibleBots(): Promise<Bot[]> {
  const user = await getCurrentUserOrNull();
  if (!user) return [];
  if (isAdmin(user)) return listBots();
  const rows = await db
    .select({ bot: bots })
    .from(botAccess)
    .innerJoin(bots, eq(botAccess.botId, bots.id))
    .where(eq(botAccess.userId, user.id))
    .orderBy(desc(bots.createdAt));
  return rows.map((r) => toClientBot(r.bot));
}

/** The bot if it exists AND the signed-in user may reach it; otherwise null. */
export async function getVisibleBot(botId: string): Promise<Bot | null> {
  const user = await getCurrentUserOrNull();
  if (!user || !(await canAccessBot(user, botId))) return null;
  return getBot(botId);
}

/**
 * Decrypted connection for a bot the signed-in user may reach; otherwise null.
 * Access is checked BEFORE the registry decrypts the key.
 */
export async function getAuthorizedConnection(botId: string): Promise<BotConnection | null> {
  const user = await getCurrentUserOrNull();
  if (!user || !(await canAccessBot(user, botId))) return null;
  return getBotConnection(botId);
}

/**
 * Like `getAuthorizedConnection`, plus the encrypted columns from the same read,
 * for a caller that re-checks "the bot is unchanged" after a long call.
 */
export async function getAuthorizedConnectionSnapshot(
  botId: string,
): Promise<BotConnectionSnapshot | null> {
  const user = await getCurrentUserOrNull();
  if (!user || !(await canAccessBot(user, botId))) return null;
  return getBotConnectionSnapshot(botId);
}

// --- Admin data helpers (callers must `requireAdmin()` first) ---------------

/** Every grant, grouped as userId → botIds. */
export async function listBotAccess(): Promise<Record<string, string[]>> {
  const rows = await db.select({ userId: botAccess.userId, botId: botAccess.botId }).from(botAccess);
  const byUser: Record<string, string[]> = {};
  for (const r of rows) (byUser[r.userId] ??= []).push(r.botId);
  return byUser;
}

/** Keep only ids of bots that still exist in the registry. */
export async function filterExistingBotIds(botIds: string[]): Promise<string[]> {
  if (botIds.length === 0) return [];
  const rows = await db.select({ id: bots.id }).from(bots).where(inArray(bots.id, botIds));
  const existing = new Set(rows.map((r) => r.id));
  return [...new Set(botIds)].filter((id) => existing.has(id));
}

/**
 * Replace a member's grants with exactly `botIds`; returns the ids actually granted.
 * neon-http has no interactive transactions, so delete + insert go in one batch.
 * The insert selects from `bots` rather than inserting literal ids, so a bot
 * deleted after the caller's `filterExistingBotIds` is skipped instead of
 * tripping the FK and failing the whole grant.
 */
export async function setMemberBotAccess(
  userId: string,
  botIds: string[],
  grantedBy: string,
): Promise<string[]> {
  const clear = db.delete(botAccess).where(eq(botAccess.userId, userId));
  if (botIds.length === 0) {
    await clear;
    return [];
  }
  const [, granted] = await db.batch([
    clear,
    db
      .insert(botAccess)
      .select((qb) =>
        qb
          .select({
            userId: sql<string>`${userId}`.as("user_id"),
            botId: bots.id,
            grantedBy: sql<string>`${grantedBy}`.as("granted_by"),
            createdAt: sql<Date>`now()`.as("created_at"),
          })
          .from(bots)
          .where(inArray(bots.id, botIds)),
      )
      .returning({ botId: botAccess.botId }),
  ]);
  return granted.map((r) => r.botId);
}
