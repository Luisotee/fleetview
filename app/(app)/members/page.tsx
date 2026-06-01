import { desc, isNull } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import {
  MembersPageClient,
  type Member,
  type PendingInvite,
} from "@/components/members/members-page-client";
import { auth } from "@/lib/auth";
import { getCurrentUserOrNull } from "@/lib/current-user";
import { db } from "@/lib/db";
import { invitations } from "@/lib/db/schema";

export const dynamic = "force-dynamic";

// Module-level (not in render) so the current time read stays out of the
// component body — `react-hooks/purity` only analyses component/hook bodies.
function daysUntil(date: Date): number {
  return Math.max(0, Math.ceil((date.getTime() - Date.now()) / 86_400_000));
}

export default async function MembersPage() {
  // Admin-only. The (app) layout already blocks signed-out users; here we send
  // non-admins back to the fleet rather than rendering an error.
  const me = await getCurrentUserOrNull();
  if (!me) redirect("/login");
  if (me.role !== "admin") redirect("/");

  const hdrs = await headers();
  // Single org — 100 is plenty. If a fleet ever outgrows it, this silently caps;
  // add pagination then rather than bumping the number indefinitely.
  const res = await auth.api.listUsers({ headers: hdrs, query: { limit: 100 } });
  const rawUsers = (res?.users ?? []) as Array<{
    id: string;
    name: string;
    email: string;
    username?: string | null;
    role?: string | null;
    createdAt: string | Date;
  }>;

  const members: Member[] = rawUsers.map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    username: u.username ?? null,
    role: u.role === "admin" ? "admin" : "member",
    createdAt: new Date(u.createdAt).toISOString(),
  }));

  const pending = await db
    .select()
    .from(invitations)
    .where(isNull(invitations.acceptedAt))
    .orderBy(desc(invitations.createdAt));
  const invites: PendingInvite[] = pending.map((i) => ({
    id: i.id,
    email: i.email,
    role: i.role === "admin" ? "admin" : "member",
    daysLeft: daysUntil(i.expiresAt),
  }));

  return <MembersPageClient currentUserId={me.id} members={members} invites={invites} />;
}
