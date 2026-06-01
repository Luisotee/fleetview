import { eq } from "drizzle-orm";
import Link from "next/link";
import { getTranslations } from "next-intl/server";

import { AuthCard } from "@/components/auth/auth-card";
import { InviteAcceptForm } from "@/components/auth/invite-accept-form";
import { Button } from "@/components/button";
import { db } from "@/lib/db";
import { invitations } from "@/lib/db/schema";

export const dynamic = "force-dynamic";

export default async function InvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const t = await getTranslations("Invite");

  const [invite] = await db
    .select()
    .from(invitations)
    .where(eq(invitations.token, token))
    .limit(1);
  const valid = invite && invite.acceptedAt === null && invite.expiresAt > new Date();

  if (!valid) {
    return (
      <AuthCard title={t("invalidTitle")} subtitle={t("subtitle")}>
        <p className="mb-4 text-[12.5px] leading-relaxed text-[var(--fg-2)]">{t("invalidBody")}</p>
        <Link href="/login">
          <Button variant="secondary" icon="arrowRight" className="w-full justify-center">
            {t("backToLogin")}
          </Button>
        </Link>
      </AuthCard>
    );
  }

  return (
    <AuthCard title={t("title")} subtitle={t("subtitle")}>
      <InviteAcceptForm token={token} email={invite.email} />
    </AuthCard>
  );
}
