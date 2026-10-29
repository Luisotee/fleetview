/**
 * Bootstrap the first admin. Registration is invite-only, so the very first
 * account is created out-of-band here.
 *
 *   pnpm db:seed-admin
 *
 * Reads SEED_ADMIN_EMAIL / SEED_ADMIN_USERNAME / SEED_ADMIN_PASSWORD (+ optional
 * SEED_ADMIN_NAME) plus DATABASE_URL and BETTER_AUTH_SECRET from .env.local.
 * Idempotent: re-running once the admin exists is a no-op.
 *
 * Standalone on purpose — it builds its OWN db client and Better Auth instance
 * (reusing buildAuthOptions, with the invite gate OFF) rather than importing the
 * app's server-only `lib/auth.ts`/`lib/db`, which would throw under plain tsx.
 */
import { config } from "dotenv";

config({ path: ".env.local" });

import { neon } from "@neondatabase/serverless";
import { betterAuth } from "better-auth";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-http";

import { user } from "../lib/db/auth-schema";
import * as schema from "../lib/db/schema";
import { buildAuthOptions } from "../lib/auth-options";

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const username = process.env.SEED_ADMIN_USERNAME?.trim();
  const password = process.env.SEED_ADMIN_PASSWORD;
  const name = process.env.SEED_ADMIN_NAME?.trim() || "FleetView Admin";

  if (!databaseUrl) throw new Error("DATABASE_URL is not set (see .env.local).");
  if (!process.env.BETTER_AUTH_SECRET) {
    throw new Error("BETTER_AUTH_SECRET is not set (see .env.local).");
  }
  if (!email || !username || !password) {
    throw new Error(
      "SEED_ADMIN_EMAIL, SEED_ADMIN_USERNAME and SEED_ADMIN_PASSWORD are all required.",
    );
  }

  const db = drizzle(neon(databaseUrl), { schema });

  const existing = await db.select().from(user).where(eq(user.email, email)).limit(1);
  if (existing.length > 0) {
    console.log(`✓ Admin already exists (${email}) — nothing to do.`);
    return;
  }

  // Invite gate OFF: the bootstrap admin has no invitation to satisfy it.
  const auth = betterAuth(buildAuthOptions(db, { enableInviteGate: false }));

  // `username` is accepted by the sign-up endpoint (username plugin) but isn't in
  // the inferred body type — pass via a typed const to avoid the excess check.
  const body = { email, password, name, username };
  await auth.api.signUpEmail({ body });

  // The admin plugin's defaultRole makes them a "member"; promote to admin.
  await db.update(user).set({ role: "admin" }).where(eq(user.email, email));

  console.log(`✓ Created admin @${username}. Sign in at /login with ${email}.`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("✗ Seed failed:", err instanceof Error ? err.message : err);
    process.exit(1);
  });
