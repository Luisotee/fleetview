import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { AuthCard } from "@/components/auth/auth-card";
import { LoginForm } from "@/components/auth/login-form";
import { getCurrentUserOrNull } from "@/lib/current-user";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string; reason?: string }>;
}) {
  const user = await getCurrentUserOrNull();
  if (user) redirect("/");

  const { callbackUrl, reason } = await searchParams;
  // Only allow same-site relative redirects (no protocol-relative "//host").
  const safeCallback =
    callbackUrl && callbackUrl.startsWith("/") && !callbackUrl.startsWith("//")
      ? callbackUrl
      : "/";

  const t = await getTranslations("Login");
  return (
    <AuthCard title={t("title")} subtitle={t("subtitle")}>
      <LoginForm callbackUrl={safeCallback} invalidInvite={reason === "invalid-invite"} />
    </AuthCard>
  );
}
