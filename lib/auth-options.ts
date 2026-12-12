/**
 * Better Auth configuration factory — deliberately NOT `server-only`.
 *
 * Both the app's server instance (`lib/auth.ts`) and the standalone bootstrap
 * script (`scripts/seed-admin.ts`, run under `tsx`) build a Better Auth instance
 * from this one place, so their config can never drift. The `db` is passed in
 * (rather than imported) so this module never pulls in the `server-only`
 * `lib/db/index.ts` — that import throws outside a React Server runtime.
 *
 * `nextCookies()` is intentionally NOT added here: it reaches for `next/headers`
 * and only belongs in the Next.js instance (added in `lib/auth.ts`). The seed
 * runs with `enableInviteGate: false` so the first admin can be created before
 * any invitation exists.
 */
import { AsyncLocalStorage } from "node:async_hooks";

import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { admin, username } from "better-auth/plugins";
import { createAccessControl } from "better-auth/plugins/access";
import { adminAc, defaultStatements } from "better-auth/plugins/admin/access";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import type { NeonHttpDatabase } from "drizzle-orm/neon-http";

import { account, invitations, session, user, verification } from "./db/auth-schema";
import type * as schema from "./db/schema";

type Database = NeonHttpDatabase<typeof schema>;

export const ROLES = ["admin", "member"] as const;
export type Role = (typeof ROLES)[number];

// How recently the invite must have been claimed (via its token, in
// acceptInviteAction) for the sign-up gate to honor it. The claim and the gate
// read happen in the same request, so this only needs to tolerate retries. The
// claim alone is not enough (it is matched by email); see `inviteSignUpContext`.
const CLAIM_WINDOW_MS = 10 * 60_000;

/**
 * Marks a sign-up that acceptInviteAction runs itself, for one invited email.
 * The gate honors an invite only inside this context, so a direct POST to the
 * public /api/auth/sign-up/email (a different async context) can never ride on
 * someone else's claim, even within the claim window.
 */
export const inviteSignUpContext = new AsyncLocalStorage<{ email: string; inviteId?: string }>();

// Two roles: "admin" (full user-management permissions) and "member" (none of
// them — members use the fleet but can't manage people). Defining them through
// the access controller makes "member" a first-class role across the typed APIs.
const ac = createAccessControl(defaultStatements);
const adminRole = ac.newRole(adminAc.statements);
const memberRole = ac.newRole({});

export function buildAuthOptions(
  db: Database,
  { enableInviteGate }: { enableInviteGate: boolean },
) {
  return {
    secret: process.env.BETTER_AUTH_SECRET,
    baseURL: process.env.BETTER_AUTH_URL,
    // Login is email + password only. The username plugin stays for sign-up
    // (members pick one to identify them), so close its sign-in route.
    //
    // The admin routes below are also closed over HTTP: the Members server
    // actions (lib/actions/members.ts) do the same work through `auth.api.*`
    // and add the audit row, bot-grant clearing and session revocation, which
    // the raw routes would skip. `disabledPaths` is checked only in Better
    // Auth's HTTP router `onRequest` (and the OpenAPI generator), never on
    // direct `auth.api.*` calls, so the server actions keep working. Nothing
    // in the client bundle calls these routes (authClient only does
    // signIn.email and signOut). Paths are relative to the base path.
    disabledPaths: [
      "/sign-in/username",
      "/admin/ban-user",
      "/admin/create-user",
      "/admin/get-user",
      "/admin/has-permission",
      "/admin/impersonate-user",
      "/admin/list-user-sessions",
      "/admin/list-users",
      "/admin/remove-user",
      "/admin/revoke-user-session",
      "/admin/revoke-user-sessions",
      "/admin/set-role",
      "/admin/set-user-password",
      "/admin/stop-impersonating",
      "/admin/unban-user",
      "/admin/update-user",
      "/update-session",
    ],
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: { user, session, account, verification },
    }),
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: false,
      minPasswordLength: 8,
    },
    plugins: [
      username({ minUsernameLength: 3, maxUsernameLength: 30 }),
      admin({
        ac,
        roles: { admin: adminRole, member: memberRole },
        defaultRole: "member",
        adminRoles: ["admin"],
      }),
    ],
    ...(enableInviteGate
      ? {
          databaseHooks: {
            user: {
              create: {
                // Invite-only gate. Requires a *recently claimed* (token-presented)
                // pending invitation for the email — a raw POST to the public
                // sign-up endpoint has no claim and is rejected. Stamps the invited
                // role onto the user. acceptInviteAction marks the invite consumed.
                async before(newUser: { email?: string }) {
                  const email = newUser.email?.toLowerCase();
                  if (!email) {
                    throw new APIError("BAD_REQUEST", { message: "Email is required." });
                  }
                  const store = inviteSignUpContext.getStore();
                  if (!store || store.email !== email || !store.inviteId) {
                    throw new APIError("FORBIDDEN", {
                      message: "Registration is by invitation only.",
                    });
                  }
                  const now = new Date();
                  const [invite] = await db
                    .select()
                    .from(invitations)
                    .where(
                      and(
                        eq(invitations.id, store.inviteId),
                        eq(invitations.email, email),
                        isNull(invitations.acceptedAt),
                        gt(invitations.expiresAt, now),
                        gt(invitations.claimedAt, new Date(now.getTime() - CLAIM_WINDOW_MS)),
                      ),
                    )
                    .orderBy(desc(invitations.claimedAt))
                    .limit(1);
                  if (!invite) {
                    throw new APIError("FORBIDDEN", {
                      message: "Registration is by invitation only.",
                    });
                  }
                  // Authority lapses with the inviter: recheck they are still admin.
                  if (invite.invitedBy !== "seed") {
                    const [inviter] = await db
                      .select({ role: user.role })
                      .from(user)
                      .where(eq(user.id, invite.invitedBy))
                      .limit(1);
                    if (inviter?.role !== "admin") {
                      throw new APIError("FORBIDDEN", {
                        message: "Registration is by invitation only.",
                      });
                    }
                  }
                  return { data: { ...newUser, role: invite.role } };
                },
              },
            },
          },
        }
      : {}),
  };
}
