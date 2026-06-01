import "server-only";

import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";

import { buildAuthOptions } from "./auth-options";
import { db } from "./db";

// The app's Better Auth instance. Sees the decrypted secret + DB, so it is
// server-only — reachable from Server Components, Server Actions, and the
// /api/auth/[...all] route handler. `nextCookies()` must be the last plugin.
const base = buildAuthOptions(db, { enableInviteGate: true });

export const auth = betterAuth({
  ...base,
  plugins: [...base.plugins, nextCookies()],
});

export type Session = typeof auth.$Infer.Session;
