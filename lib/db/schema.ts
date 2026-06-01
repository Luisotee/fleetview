import { sql } from "drizzle-orm";
import { jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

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

export type BotRow = typeof bots.$inferSelect;
export type NewBotRow = typeof bots.$inferInsert;
export type AuditRow = typeof auditLog.$inferSelect;
export type NewAuditRow = typeof auditLog.$inferInsert;
