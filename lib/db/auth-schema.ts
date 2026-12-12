/**
 * Better Auth tables — hand-written to mirror better-auth@1.7.30's own schema
 * (core `getAuthTables` + the `username` and `admin` plugin field additions).
 *
 * This file is intentionally NOT `server-only`: the drizzle adapter, the
 * `lib/auth-options.ts` factory, and the standalone `scripts/seed-admin.ts`
 * all import table objects from here (the seed runs under plain `tsx`, where
 * an `import "server-only"` would throw).
 *
 * The drizzle adapter matches Better Auth fields by the JS property key, so the
 * keys below are camelCase (`emailVerified`, `expiresAt`, …) exactly as Better
 * Auth names them; only the SQL column names are snake_case. Better Auth
 * generates string ids and supplies createdAt/updatedAt, so ids are plain text
 * and timestamps carry insert-safe defaults.
 */
import { sql } from "drizzle-orm";
import { boolean, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
  // username plugin
  username: text("username").unique(),
  displayUsername: text("display_username"),
  // admin plugin
  role: text("role"),
  banned: boolean("banned").default(false),
  banReason: text("ban_reason"),
  banExpires: timestamp("ban_expires", { withTimezone: true }),
});

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  // admin plugin (impersonation)
  impersonatedBy: text("impersonated_by"),
});

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

/**
 * Invitations — NOT a Better Auth table. Powers the copy-link invite flow:
 * an admin creates a row, shares `/invite/<token>`, and the invitee signs up.
 * The invite-only gate (lib/auth-options.ts) reads this table on user create.
 * Follows the project's own conventions (uuid id, tz-aware timestamps); FKs are
 * not enforced at the DB level here, matching `bots`/`auditLog`.
 */
export const invitations = pgTable(
  "invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    role: text("role").notNull().default("member"), // "admin" | "member"
    // Bots a *member* invitee is granted on accept (ignored for admins, who see all).
    botIds: uuid("bot_ids")
      .array()
      .notNull()
      .default(sql`ARRAY[]::uuid[]`),
    token: text("token").notNull().unique(),
    invitedBy: text("invited_by").notNull(), // user.id (Better Auth text id) or "seed"
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    // Set (only) by presenting the token at accept time; the sign-up gate requires a
    // recent claim, so the token — not just the email — is what unlocks registration.
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    // One pending invite per email.
    uniqueIndex("invitations_pending_email_unq")
      .on(t.email)
      .where(sql`"accepted_at" IS NULL`),
  ],
);

export type InvitationRow = typeof invitations.$inferSelect;
export type NewInvitationRow = typeof invitations.$inferInsert;
