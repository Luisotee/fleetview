import { sql } from "drizzle-orm";
import {
  boolean,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { user } from "./auth-schema";

// Better Auth tables (user/session/account/verification) + the invitations
// table. Re-exported so the drizzle client (lib/db/index.ts) and drizzle-kit
// (drizzle.config.ts → ./lib/db/schema.ts) both see the full schema.
export * from "./auth-schema";

/**
 * The bot registry. One row per deployed bot FleetView talks to.
 * The API key is stored encrypted at rest (AES-256-GCM, see lib/crypto.ts):
 * ciphertext + iv + authTag. The plaintext key is never persisted or logged.
 */
export const bots = pgTable("bots", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  baseUrl: text("base_url").notNull(),
  apiKeyCiphertext: text("api_key_ciphertext").notNull(),
  apiKeyIv: text("api_key_iv").notNull(),
  apiKeyAuthTag: text("api_key_auth_tag").notNull(),
  // 'whatsapp' (Baileys) | 'whatsapp-cloud' | 'telegram'
  channels: text("channels")
    .array()
    .notNull()
    .default(sql`ARRAY[]::text[]`),
  avatarColor: text("avatar_color").notNull().default("#5b8cff"),
  description: text("description"),
  createdBy: text("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Per-member bot grants. Admins can reach every bot regardless; a member can
 * reach only the bots listed here for them. Real FKs (unlike the soft ones
 * elsewhere) so removing a member or deleting a bot clears its grants.
 * Read and written only through lib/access.ts.
 */
export const botAccess = pgTable(
  "bot_access",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    botId: uuid("bot_id")
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
    grantedBy: text("granted_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.botId] })],
);

/**
 * Lightweight audit trail: who changed what, when. Never stores secrets
 * (no API keys, no QR payloads) in `meta`.
 */
export const auditLog = pgTable("audit_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  botId: uuid("bot_id"),
  actor: text("actor").notNull(),
  action: text("action").notNull(),
  meta: jsonb("meta"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Prompt version history. One row per prompt change made *through FleetView*
 * (save / revert / restore). The bot itself keeps no history, so we snapshot the
 * resulting state here to power the timeline, diffs, and restore. Prompt content
 * is not secret (it is already visible in the editor), so it is safe to persist.
 * `botId` is a soft FK (no constraint) so history survives a bot deletion.
 */
export const promptVersions = pgTable(
  "prompt_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    botId: uuid("bot_id").notNull(),
    version: integer("version").notNull(),
    content: text("content").notNull(),
    isOverridden: boolean("is_overridden").notNull(),
    // 'save' | 'revert' | 'restore'
    action: text("action").notNull(),
    note: text("note"),
    // The prompt section this version belongs to (a bot's /admin/prompt/sections key);
    // null = the whole prompt (the legacy editor, and every row from before sections).
    section: text("section"),
    author: text("author").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  // Per-bot version numbers are unique: this both matches every query's
  // `version DESC` ordering and turns the recordPromptVersion read-then-insert
  // race into a loud, retryable conflict instead of a silent duplicate.
  (t) => [unique("prompt_versions_bot_version_unq").on(t.botId, t.version)],
);

export type BotRow = typeof bots.$inferSelect;
export type NewBotRow = typeof bots.$inferInsert;
export type BotAccessRow = typeof botAccess.$inferSelect;
export type AuditRow = typeof auditLog.$inferSelect;
export type NewAuditRow = typeof auditLog.$inferInsert;
export type PromptVersionRow = typeof promptVersions.$inferSelect;
export type NewPromptVersionRow = typeof promptVersions.$inferInsert;
