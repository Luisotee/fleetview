import "server-only";

/**
 * Auth is intentionally skipped for the prototype (FleetView is internal-only;
 * Better Auth will be wired in later as a single organisation where an admin
 * invites teammates by email).
 *
 * This is the ONE place that knows "who the current user is". Everything else
 * (audit log actor, the top-bar user menu) goes through here, so dropping a real
 * auth layer in later is a single-file change — no "current user" assumptions
 * scattered across the codebase.
 */
export type CurrentUser = {
  email: string;
  name: string;
  role: string;
  orgId: string;
};

const STUB_USER: CurrentUser = {
  email: "admin@fleetview.local",
  name: "FleetView Admin",
  role: "admin",
  orgId: "org_default",
};

export async function getCurrentUser(): Promise<CurrentUser> {
  // TODO(auth): replace with Better Auth session lookup.
  return STUB_USER;
}
