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
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { admin, username } from "better-auth/plugins";
import { createAccessControl } from "better-auth/plugins/access";
import { adminAc, defaultStatements } from "better-auth/plugins/admin/access";
import { and, eq, gt, isNull } from "drizzle-orm";
import type { NeonHttpDatabase } from "drizzle-orm/neon-http";

import { account, invitations, session, user, verification } from "./db/auth-schema";
import type * as schema from "./db/schema";

type Database = NeonHttpDatabase<typeof schema>;

export const ROLES = ["admin", "member"] as const;
export type Role = (typeof ROLES)[number];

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
                // Invite-only gate: reject any sign-up whose email has no valid
                // pending invitation, and stamp the invited role onto the user.
                async before(newUser: { email?: string }) {
                  const email = newUser.email?.toLowerCase();
                  if (!email) {
                    throw new APIError("BAD_REQUEST", { message: "Email is required." });
                  }
                  const [invite] = await db
                    .select()
                    .from(invitations)
                    .where(
                      and(
                        eq(invitations.email, email),
                        isNull(invitations.acceptedAt),
                        gt(invitations.expiresAt, new Date()),
                      ),
                    )
                    .limit(1);
                  if (!invite) {
                    throw new APIError("FORBIDDEN", {
                      message: "Registration is by invitation only.",
                    });
                  }
                  return { data: { ...newUser, role: invite.role } };
                },
                // Consume the invitation once the account exists (single-use).
                async after(createdUser: { email?: string }) {
                  const email = createdUser.email?.toLowerCase();
                  if (!email) return;
                  await db
                    .update(invitations)
                    .set({ acceptedAt: new Date() })
                    .where(and(eq(invitations.email, email), isNull(invitations.acceptedAt)));
                },
              },
            },
          },
        }
      : {}),
  };
}
