import { asc, desc, isNull } from "drizzle-orm";
import { redirect } from "next/navigation";

import {
  MembersPageClient,
  type AssignableBot,
  type Member,
  type PendingInvite,
} from "@/components/members/members-page-client";
import { listBotAccess } from "@/lib/access";
import { getCurrentUserOrNull } from "@/lib/current-user";
import { db } from "@/lib/db";
import { invitations, user } from "@/lib/db/schema";
import { listBots } from "@/lib/registry";

export const dynamic = "force-dynamic";

// Module-level (not in render) so the current time read stays out of the
// component body — `react-hooks/purity` only analyses component/hook bodies.
function daysUntil(date: Date): number {
  return Math.max(0, Math.ceil((date.getTime() - Date.now()) / 86_400_000));
}

export default async function MembersPage() {
  // Every signed-in user can see the team and change their own password. The
  // (app) layout already blocks signed-out users; admin-only controls are hidden
  // in the client and enforced by `requireAdmin()` in the server actions.
  const me = await getCurrentUserOrNull();
  if (!me) redirect("/login");
  const isAdmin = me.role === "admin";

  // Read the user table directly rather than `auth.api.listUsers` — that is an
  // admin-plugin endpoint and rejects member sessions.
  // Single org — 100 is plenty. If a fleet ever outgrows it, this silently caps;
  // add pagination then rather than bumping the number indefinitely.
  const rows = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      username: user.username,
      role: user.role,
      createdAt: user.createdAt,
    })
    .from(user)
    .orderBy(asc(user.createdAt))
    .limit(100);

  const members: Member[] = rows.map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    username: u.username ?? null,
    role: u.role === "admin" ? "admin" : "member",
    createdAt: u.createdAt.toISOString(),
  }));

  // Pending invites are admin-only — never ship invitee emails to members.
  const pending = isAdmin
    ? await db
        .select()
        .from(invitations)
        .where(isNull(invitations.acceptedAt))
        .orderBy(desc(invitations.createdAt))
    : [];
  const invites: PendingInvite[] = pending.map((i) => ({
    id: i.id,
    email: i.email,
    role: i.role === "admin" ? "admin" : "member",
    daysLeft: daysUntil(i.expiresAt),
  }));

  // Bot access pickers are admin-only too: members never receive the bot list or grants.
  // Only id/name/colour are shipped — never the base URL or key material.
  const [allBots, botAccess] = isAdmin
    ? await Promise.all([listBots(), listBotAccess()])
    : [[], {}];
  const bots: AssignableBot[] = allBots.map((b) => ({
    id: b.id,
    name: b.name,
    avatarColor: b.avatarColor,
  }));

  return (
    <MembersPageClient
      currentUserId={me.id}
      isAdmin={isAdmin}
      members={members}
      invites={invites}
      bots={bots}
      botAccess={botAccess}
    />
  );
}
