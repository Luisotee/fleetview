"use server";

import { randomUUID } from "node:crypto";

import { isAPIError } from "better-auth/api";
import { and, eq, gt, isNull } from "drizzle-orm";
import { getTranslations } from "next-intl/server";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import { filterExistingBotIds, setMemberBotAccess } from "@/lib/access";
import { auth } from "@/lib/auth";
import { inviteSignUpContext } from "@/lib/auth-options";
import { requireAdmin } from "@/lib/current-user";
import { db } from "@/lib/db";
import { invitations, session, user } from "@/lib/db/schema";
import { hashInviteToken } from "@/lib/invite-token";
import { writeAudit } from "@/lib/registry";
import { genericErrorMessage, isInternalDbError } from "@/lib/safe-error";

export type ActionState = { ok: boolean; error?: string };
/** createInviteAction additionally returns the new token so the UI can build the link. */
export type CreateInviteState = ActionState & { token?: string };

type ErrorT = Awaited<ReturnType<typeof getTranslations<"Errors">>>;

// Map a thrown Error to a localized message. "forbidden"/"unauthenticated" are
// Error keys from current-user guards; anything else (e.g. a Better Auth API
// error) is surfaced verbatim, except database driver errors (SQL + parameters).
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

function firstError(t: ErrorT, parsed: z.ZodError): string {
  const key = parsed.issues[0]?.message ?? "invalidInput";
  return t(key as Parameters<ErrorT>[0]);
}

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

const createSchema = z.object({
  email: z.string().trim().email("emailInvalid"),
  role: z.enum(["admin", "member"]),
  botIds: z.array(z.string().uuid("invalidInput")).max(500),
});

const acceptSchema = z.object({
  // Mirrors the username plugin's default validator, so a bad username gets a
  // localized error here instead of Better Auth's English one.
  username: z
    .string()
    .trim()
    .min(3, "usernameTooShort")
    .max(30, "usernameTooLong")
    .regex(/^[a-zA-Z0-9_.]+$/, "usernameInvalid"),
  name: z.string().trim().min(1, "nameRequired"),
  password: z.string().min(8, "passwordTooShort"),
});

/** Admin-only: create a one-time invite and return its token for the copy-link UI. */
export async function createInviteAction(
  _prev: CreateInviteState,
  formData: FormData,
): Promise<CreateInviteState> {
  const t = await getTranslations("Errors");
  try {
    const admin = await requireAdmin();
    const parsed = createSchema.safeParse({
      email: String(formData.get("email") ?? ""),
      role: String(formData.get("role") ?? "member"),
      botIds: formData.getAll("botIds").map(String),
    });
    if (!parsed.success) return { ok: false, error: firstError(t, parsed.error) };

    const email = parsed.data.email.toLowerCase();
    const [existing] = await db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, email))
      .limit(1);
    if (existing) return { ok: false, error: t("accountExists") };
    // Admins reach every bot, so bot grants only apply to member invites.
    const botIds =
      parsed.data.role === "member" ? await filterExistingBotIds(parsed.data.botIds) : [];
    // One pending invite per email: re-inviting replaces any outstanding link,
    // atomically, so a revoke racing a re-invite cannot leave two pending rows.
    const token = randomUUID();
    await db.batch([
      db.delete(invitations).where(and(eq(invitations.email, email), isNull(invitations.acceptedAt))),
      db.insert(invitations).values({
        email,
        role: parsed.data.role,
        botIds,
        token: hashInviteToken(token),
        invitedBy: admin.id,
        expiresAt: new Date(Date.now() + INVITE_TTL_MS),
      }),
    ]);
    await writeAudit({
      botId: null,
      actor: admin.email,
      action: "member.invite",
      meta: { email, role: parsed.data.role, botIds },
    });
    revalidatePath("/members");
    return { ok: true, token };
  } catch (err) {
    return { ok: false, error: errMsg(err, t) };
  }
}

/**
 * Public: accept an invite. Validates the token, then signs the invitee up via
 * Better Auth — the invite-only gate (lib/auth-options.ts) double-checks the
 * email has a pending invite, assigns the invited role, and marks it consumed.
 * `signUpEmail` auto-signs-in; `nextCookies()` writes the session cookie.
 */
export async function acceptInviteAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getTranslations("Errors");
  const token = String(formData.get("token") ?? "");
  const parsed = acceptSchema.safeParse({
    username: String(formData.get("username") ?? ""),
    name: String(formData.get("name") ?? ""),
    password: String(formData.get("password") ?? ""),
  });
  if (!parsed.success) return { ok: false, error: firstError(t, parsed.error) };

  // Atomically *claim* the invite with the token — this is what the sign-up gate
  // requires, so the token (not just the email) is what unlocks registration.
  const [invite] = await db
    .update(invitations)
    .set({ claimedAt: new Date() })
    .where(
      and(
        eq(invitations.token, hashInviteToken(token)),
        isNull(invitations.acceptedAt),
        gt(invitations.expiresAt, new Date()),
      ),
    )
    .returning();
  if (!invite) {
    return { ok: false, error: t("inviteInvalid") };
  }
  // Authority granted by an admin lapses with that admin: refuse an invite whose
  // inviter was removed or is no longer an admin ("seed" = the bootstrap admin).
  if (invite.invitedBy !== "seed") {
    const [inviter] = await db
      .select({ role: user.role })
      .from(user)
      .where(eq(user.id, invite.invitedBy))
      .limit(1);
    if (inviter?.role !== "admin") return { ok: false, error: t("inviteInvalid") };
  }

  let userId: string;
  try {
    // `username` is accepted by the sign-up endpoint (username plugin) but isn't
    // in the inferred body type; passing a typed const avoids the excess-property
    // check while still sending it.
    const body = {
      email: invite.email,
      password: parsed.data.password,
      name: parsed.data.name,
      username: parsed.data.username,
    };
    const reqHeaders = await headers();
    const { user: created } = await inviteSignUpContext.run(
      { email: invite.email, inviteId: invite.id },
      () => auth.api.signUpEmail({ body, headers: reqHeaders }),
    );
    // Consume this specific invite (single-use, deterministic). If it was revoked
    // while the account was being created, delete the just-created user (its
    // sessions/accounts cascade) and fail.
    const consumed = await db
      .update(invitations)
      .set({ acceptedAt: new Date() })
      .where(and(eq(invitations.id, invite.id), isNull(invitations.acceptedAt)))
      .returning({ id: invitations.id });
    if (consumed.length === 0) {
      try {
        await db.delete(user).where(eq(user.id, created.id));
      } catch (cleanupErr) {
        // Never leave the just-created account (and its session cookie) alive
        // silently: log it, revoke its sessions as a fallback, and audit it.
        console.error(`invite accept: cleanup delete failed for user ${created.id}`, cleanupErr);
        // Fallback: drop the sessions directly. The admin-plugin endpoint the auth
        // client exposes requires an admin session, and these are the invitee's
        // headers (no session), so it would always answer UNAUTHORIZED.
        await db
          .delete(session)
          .where(eq(session.userId, created.id))
          .catch((revokeErr) => console.error(`invite accept: session revoke failed for user ${created.id}`, revokeErr));
        await writeAudit({
          botId: null,
          actor: invite.email,
          action: "member.invite-cleanup-failed",
          meta: { userId: created.id, role: invite.role, source: "invite" },
        }).catch((auditErr) => console.error(`invite accept: cleanup audit failed for user ${created.id}`, auditErr));
      }
      return { ok: false, error: t("inviteInvalid") };
    }
    userId = created.id;
    // Always audit acceptance, for every role.
    try {
      await writeAudit({
        botId: null,
        actor: invite.email,
        action: "member.accepted",
        meta: { userId, role: invite.role, source: "invite" },
      });
    } catch (err) {
      console.error(`invite accept: acceptance audit failed for user ${userId}`, err);
    }
  } catch (err) {
    if (isAPIError(err)) {
      const code = err.body?.code;
      if (code === "USERNAME_IS_ALREADY_TAKEN") return { ok: false, error: t("usernameTaken") };
      if (code === "INVALID_USERNAME") return { ok: false, error: t("usernameInvalid") };
      if (code === "USER_ALREADY_EXISTS" || code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL") {
        return { ok: false, error: t("accountExists") };
      }
    }
    // Public, unauthenticated action: only Better Auth API errors and the guard keys
    // may show their message; anything else is logged and replaced by a generic one.
    const isGuardKey =
      err instanceof Error && (err.message === "forbidden" || err.message === "unauthenticated");
    if (!isAPIError(err) && !isGuardKey) {
      console.error("invite accept: unexpected sign-up error", err);
      return { ok: false, error: t("actionFailed") };
    }
    return { ok: false, error: errMsg(err, t) };
  }

  // Apply the bots chosen at invite time. Best-effort by design: the account exists
  // and the invite is consumed, so failing here would strand a signed-in user whose
  // retry can only hit "invite invalid". A failure is logged + audited instead, and
  // an admin can fix the grants on the Members page (the member shows "0 bots").
  if (invite.role === "member" && invite.botIds.length > 0) {
    try {
      const [inviteNow] = await db
        .select({ id: invitations.id })
        .from(invitations)
        .where(eq(invitations.id, invite.id))
        .limit(1);
      if (!inviteNow) {
        // Revoked right after acceptance: skip the grants, but audit the skip
        // instead of silently leaving the member with 0 bots.
        console.error(`invite accept: invite row gone before grants for user ${userId}`);
        try {
          await writeAudit({
            botId: null,
            actor: invite.email,
            action: "member.bot-access-failed",
            meta: { userId, botIds: invite.botIds, source: "invite" },
          });
        } catch {
          // Already logged above; never block the redirect on the audit write.
        }
      } else {
        const granted = await setMemberBotAccess(
          userId,
          await filterExistingBotIds(invite.botIds),
          invite.invitedBy,
        );
        await writeAudit({
          botId: null,
          actor: invite.email,
          action: "member.bot-access",
          meta: { userId, botIds: granted, source: "invite" },
        });
      }
    } catch (err) {
      console.error(`invite accept: bot grants failed for user ${userId}`, err);
      try {
        await writeAudit({
          botId: null,
          actor: invite.email,
          action: "member.bot-access-failed",
          meta: { userId, botIds: invite.botIds, source: "invite" },
        });
      } catch {
        // Already logged above; never block the redirect on the audit write.
      }
    }
  }
  // Server-side redirect on success: signUpEmail auto-signs-in (nextCookies sets
  // the session cookie on this response), so navigating to the gated home lands
  // the new member straight in the app — and avoids the action's auto re-render
  // showing this now-consumed invite as "unavailable".
  redirect("/");
}

/** Admin-only: revoke a pending invite. Never removes an already-accepted row. */
export async function revokeInviteAction(id: string): Promise<ActionState> {
  const t = await getTranslations("Errors");
  try {
    const admin = await requireAdmin();
    const deleted = await db
      .delete(invitations)
      .where(and(eq(invitations.id, id), isNull(invitations.acceptedAt)))
      .returning({ id: invitations.id });
    // Already accepted (or gone): nothing to revoke. Refuse rather than delete
    // the consumed row, which would strip a just-created member of their grants.
    if (deleted.length === 0) return { ok: false, error: t("invalidInput") };
    await writeAudit({
      botId: null,
      actor: admin.email,
      action: "invite.revoke",
      meta: { invitationId: id },
    });
    revalidatePath("/members");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errMsg(err, t) };
  }
}
