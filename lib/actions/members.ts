"use server";

import { getTranslations } from "next-intl/server";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";

import { isAPIError } from "better-auth/api";
import { and, eq, isNull, sql } from "drizzle-orm";

import { filterExistingBotIds, setMemberBotAccess } from "@/lib/access";
import { auth } from "@/lib/auth";
import { getCurrentUser, requireAdmin } from "@/lib/current-user";
import { db } from "@/lib/db";
import { invitations, user } from "@/lib/db/schema";
import { writeAudit } from "@/lib/registry";
import { genericErrorMessage, isInternalDbError } from "@/lib/safe-error";

export type ActionState = { ok: boolean; error?: string };

type ErrorT = Awaited<ReturnType<typeof getTranslations<"Errors">>>;

function errMsg(err: unknown, t: ErrorT): string {
  if (err instanceof Error) {
    if (err.message === "forbidden" || err.message === "unauthenticated") {
      return t(err.message as Parameters<ErrorT>[0]);
    }
    if (isInternalDbError(err)) return genericErrorMessage(err, t("actionFailed"));
    return err.message;
  }
  return t("actionFailed");
}

/** Delete the not-yet-accepted invitations an admin created (removal or demotion). */
async function dropPendingInvites(inviterId: string): Promise<void> {
  await db
    .delete(invitations)
    .where(and(eq(invitations.invitedBy, inviterId), isNull(invitations.acceptedAt)));
}

/**
 * Atomic last-admin-guarded demote/remove. The CTE locks every admin row
 * (FOR UPDATE) inside the same statement, so a concurrent demote/remove of
 * another admin waits, then re-evaluates the count against the committed
 * state — two admins demoting each other cannot both pass. Returns false
 * when the guard refused (only one admin remained).
 */
async function demoteAdminGuarded(userId: string, role: string): Promise<boolean> {
  const res = await db.execute(
    sql`WITH a AS (SELECT id FROM "user" WHERE "role" = 'admin' FOR UPDATE) UPDATE "user" SET "role" = ${role}, "updated_at" = now() WHERE "id" = ${userId} AND "role" = 'admin' AND (SELECT COUNT(*) FROM a) > 1 RETURNING "id"`,
  );
  return res.rows.length > 0;
}

async function removeAdminGuarded(userId: string): Promise<boolean> {
  const res = await db.execute(
    sql`WITH a AS (SELECT id FROM "user" WHERE "role" = 'admin' FOR UPDATE) DELETE FROM "user" WHERE "id" = ${userId} AND "role" = 'admin' AND (SELECT COUNT(*) FROM a) > 1 RETURNING "id"`,
  );
  return res.rows.length > 0;
}

const roleSchema = z.enum(["admin", "member"]);

/** Admin-only: change a member's role. Guards against self-demotion lockout. */
export async function changeMemberRoleAction(userId: string, role: string): Promise<ActionState> {
  const t = await getTranslations("Errors");
  try {
    const admin = await requireAdmin();
    const parsedRole = roleSchema.safeParse(role);
    if (!parsedRole.success) return { ok: false, error: t("invalidInput") };
    if (userId === admin.id && parsedRole.data !== "admin") {
      return { ok: false, error: t("cannotDemoteSelf") };
    }
    const [target] = await db
      .select({ role: user.role })
      .from(user)
      .where(eq(user.id, userId))
      .limit(1);
    if (!target) return { ok: false, error: t("invalidInput") };
    const roleChanges = (target.role ?? "member") !== parsedRole.data;
    const demotingAdmin = target.role === "admin" && parsedRole.data !== "admin";
    if (demotingAdmin) {
      // Guarded write FIRST: its cleanup (grants, pending invites) runs only
      // when the demotion actually landed, never on a refused guard.
      if (!(await demoteAdminGuarded(userId, parsedRole.data))) {
        return { ok: false, error: t("lastAdminProtected") };
      }
      try {
        await setMemberBotAccess(userId, [], admin.id);
        await dropPendingInvites(userId);
      } catch (cleanupErr) {
        // The demotion is committed. Its cleanup must not turn the action into a
        // false error (the role did change), so log and audit it, then carry on
        // to the main audit row.
        console.error(`member role change: cleanup failed for user ${userId}`, cleanupErr);
        await writeAudit({
          botId: null,
          actor: admin.email,
          action: "member.role-change-cleanup-failed",
          meta: { userId, role: parsedRole.data },
        }).catch((auditErr) =>
          console.error(`member role change: cleanup audit failed for user ${userId}`, auditErr),
        );
      }
    } else {
      // A role change starts the user from no bot grants: admins can't see or edit
      // grants (they reach every bot), so leftovers would silently come back on a
      // later demotion. Cleared BEFORE setRole so a promotion can't leave stale rows.
      if (roleChanges) await setMemberBotAccess(userId, [], admin.id);
      await auth.api.setRole({ headers: await headers(), body: { userId, role: parsedRole.data } });
    }
    await writeAudit({
      botId: null,
      actor: admin.email,
      action: "member.role-change",
      meta: { userId, role: parsedRole.data, clearedGrants: roleChanges },
    });
    revalidatePath("/members");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errMsg(err, t) };
  }
}

const botIdsSchema = z.array(z.string().uuid()).max(500);

/**
 * Admin-only: replace the set of bots a member can reach. Admins always reach
 * every bot, so grants are only meaningful (and only accepted) for members.
 */
export async function setMemberBotAccessAction(
  userId: string,
  botIds: string[],
): Promise<ActionState> {
  const t = await getTranslations("Errors");
  try {
    const admin = await requireAdmin();
    const parsed = botIdsSchema.safeParse(botIds);
    if (!parsed.success) return { ok: false, error: t("invalidInput") };
    const [target] = await db
      .select({ id: user.id, role: user.role })
      .from(user)
      .where(eq(user.id, userId))
      .limit(1);
    if (!target || target.role === "admin") return { ok: false, error: t("invalidInput") };

    const granted = await filterExistingBotIds(parsed.data);
    await setMemberBotAccess(userId, granted, admin.id);
    await writeAudit({
      botId: null,
      actor: admin.email,
      action: "member.bot-access",
      meta: { userId, botIds: granted },
    });
    revalidatePath("/members");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errMsg(err, t) };
  }
}

/** Admin-only: remove a member. Guards against removing yourself. */
export async function removeMemberAction(userId: string): Promise<ActionState> {
  const t = await getTranslations("Errors");
  try {
    const admin = await requireAdmin();
    if (userId === admin.id) return { ok: false, error: t("cannotRemoveSelf") };
    const [target] = await db
      .select({ email: user.email, role: user.role })
      .from(user)
      .where(eq(user.id, userId))
      .limit(1);
    // Guarded delete FIRST (admins): invite cleanup runs only once the removal
    // actually landed, never on a refused guard. Sessions/accounts cascade
    // from the user row, as auth.api.removeUser relies on the same cascade.
    if (target?.role === "admin") {
      if (!(await removeAdminGuarded(userId))) {
        return { ok: false, error: t("lastAdminProtected") };
      }
    } else {
      await auth.api.removeUser({ headers: await headers(), body: { userId } });
    }
    try {
      await dropPendingInvites(userId);
      // Also drop pending invites addressed to the removed person, so a stale
      // pre-removal invite cannot revive the account.
      if (target?.email) {
        await db
          .delete(invitations)
          .where(and(eq(invitations.email, target.email.toLowerCase()), isNull(invitations.acceptedAt)));
      }
    } catch (cleanupErr) {
      // The removal is committed; cleanup must not turn it into a false error.
      console.error(`member remove: cleanup failed for user ${userId}`, cleanupErr);
      await writeAudit({
        botId: null,
        actor: admin.email,
        action: "member.remove-cleanup-failed",
        meta: { userId },
      }).catch((auditErr) =>
        console.error(`member remove: cleanup audit failed for user ${userId}`, auditErr),
      );
    }    await writeAudit({
      botId: null,
      actor: admin.email,
      action: "member.remove",
      meta: { userId },
    });
    revalidatePath("/members");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errMsg(err, t) };
  }
}

/** Admin-only: set a member's password directly (no email reset service). */
export async function resetMemberPasswordAction(
  userId: string,
  newPassword: string,
): Promise<ActionState> {
  const t = await getTranslations("Errors");
  try {
    const admin = await requireAdmin();
    // Your own password goes through `changeOwnPasswordAction`, which requires
    // the current one.
    if (userId === admin.id) return { ok: false, error: t("useChangePassword") };
    if (!newPassword || newPassword.length < 8) {
      return { ok: false, error: t("passwordTooShort") };
    }
    const reqHeaders = await headers();
    // Revoke first (so existing sessions cannot keep a pre-reset session alive
    // during the window), set the password, then revoke again.
    await auth.api.revokeUserSessions({ headers: reqHeaders, body: { userId } });
    await auth.api.setUserPassword({ headers: reqHeaders, body: { userId, newPassword } });
    await auth.api.revokeUserSessions({ headers: reqHeaders, body: { userId } });
    // Audit the reset, never the password.
    await writeAudit({
      botId: null,
      actor: admin.email,
      action: "member.password-reset",
      meta: { userId },
    });
    revalidatePath("/members");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errMsg(err, t) };
  }
}

/**
 * Any signed-in user: change your own password. Unlike the admin reset this
 * verifies the current password, and it signs out your other sessions.
 */
export async function changeOwnPasswordAction(
  currentPassword: string,
  newPassword: string,
): Promise<ActionState> {
  const t = await getTranslations("Errors");
  try {
    const me = await getCurrentUser();
    if (!currentPassword) return { ok: false, error: t("invalidInput") };
    if (!newPassword || newPassword.length < 8) {
      return { ok: false, error: t("passwordTooShort") };
    }
    // Revoking other sessions issues a fresh session; `nextCookies()` sets its
    // cookie, so this tab stays signed in.
    await auth.api.changePassword({
      headers: await headers(),
      body: { currentPassword, newPassword, revokeOtherSessions: true },
    });
    // Audit the change, never the password.
    await writeAudit({
      botId: null,
      actor: me.email,
      action: "member.password-change",
      meta: { userId: me.id },
    });
    return { ok: true };
  } catch (err) {
    if (isAPIError(err)) {
      const code = err.body?.code;
      if (code === "INVALID_PASSWORD") return { ok: false, error: t("currentPasswordIncorrect") };
      if (code === "PASSWORD_TOO_SHORT") return { ok: false, error: t("passwordTooShort") };
      if (code === "PASSWORD_TOO_LONG") return { ok: false, error: t("passwordTooLong") };
    }
    return { ok: false, error: errMsg(err, t) };
  }
}
