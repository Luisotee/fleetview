import "server-only";

import { headers } from "next/headers";
import { cache } from "react";

import { auth } from "./auth";

/**
 * The ONE place that knows "who the current user is". Everything else (audit-log
 * actor, the top-bar user menu, admin-gated actions) goes through here, backed
 * by the Better Auth session. FleetView is a single organisation — "Terra Krya"
 * — so the org is a constant rather than a row.
 */
export type CurrentUser = {
  id: string;
  email: string;
  name: string;
  role: string; // "admin" | "member"
  orgId: string;
};

export const ORG_ID = "terra-krya" as const;
export const ORG_NAME = "Terra Krya" as const;

/** Resolve the current session user, or null if signed out. Cached per render. */
export const getCurrentUserOrNull = cache(async (): Promise<CurrentUser | null> => {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return null;
  // role/username are added by the admin/username plugins; the session user type
  // isn't augmented through our options factory, so read them defensively.
  const u = session.user as typeof session.user & { role?: string | null };
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role ?? "member",
    orgId: ORG_ID,
  };
});

/**
 * Resolve the current user, throwing if signed out. Used by Server Actions
 * (which run behind the authenticated `(app)` layout, so this is a defensive
 * guard) — the thrown key is surfaced via the action's catch. Layouts/pages that
 * need to redirect should call `getCurrentUserOrNull` and `redirect("/login")`.
 */
export async function getCurrentUser(): Promise<CurrentUser> {
  const user = await getCurrentUserOrNull();
  if (!user) throw new Error("unauthenticated");
  return user;
}

/** Require an admin; throws "forbidden" otherwise. Call atop admin-only actions. */
export async function requireAdmin(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (user.role !== "admin") throw new Error("forbidden");
  return user;
}
