"use server";

import { getTranslations } from "next-intl/server";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";

import { auth } from "@/lib/auth";
import { requireAdmin } from "@/lib/current-user";
import { writeAudit } from "@/lib/registry";

export type ActionState = { ok: boolean; error?: string };

type ErrorT = Awaited<ReturnType<typeof getTranslations<"Errors">>>;

function errMsg(err: unknown, t: ErrorT): string {
  if (err instanceof Error) {
    if (err.message === "forbidden" || err.message === "unauthenticated") {
      return t(err.message as Parameters<ErrorT>[0]);
    }
    return err.message;
  }
  return t("actionFailed");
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
    await auth.api.setRole({ headers: await headers(), body: { userId, role: parsedRole.data } });
    await writeAudit({
      botId: null,
      actor: admin.email,
      action: "member.role-change",
      meta: { userId, role: parsedRole.data },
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
    await auth.api.removeUser({ headers: await headers(), body: { userId } });
    await writeAudit({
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
    if (!newPassword || newPassword.length < 8) {
      return { ok: false, error: t("passwordTooShort") };
    }
    await auth.api.setUserPassword({ headers: await headers(), body: { userId, newPassword } });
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
