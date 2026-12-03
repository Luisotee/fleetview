"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { AuthError, AuthField } from "@/components/auth/auth-card";
import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { authClient } from "@/lib/auth-client";
import { safeCallbackUrl } from "@/lib/safe-callback";

export function LoginForm({
  callbackUrl,
  invalidInvite = false,
}: {
  callbackUrl: string;
  invalidInvite?: boolean;
}) {
  const t = useTranslations("Login");
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const email = String(fd.get("email") ?? "").trim();
    const password = String(fd.get("password") ?? "");
    setError(null);
    start(async () => {
      const { error: err } = await authClient.signIn.email({ email, password });
      if (err) {
        // Only a 401 means bad credentials; a rate limit or server error shouldn't
        // send someone to reset a password that was right.
        setError(err.status === 401 ? t("invalidCredentials") : t("signInFailed"));
        return;
      }
      router.push(safeCallbackUrl(callbackUrl));
      router.refresh();
    });
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3.5">
      {invalidInvite && (
        <div
          className="flex items-start gap-2 rounded-md p-2.5 text-[12px]"
          style={{
            background: "rgba(245,180,84,0.08)",
            border: "1px solid rgba(245,180,84,0.25)",
            color: "#fcd34d",
          }}
        >
          <Icon name="alert" size={14} className="mt-0.5 shrink-0" />
          {t("inviteExpired")}
        </div>
      )}

      <AuthField label={t("emailLabel")}>
        <input
          name="email"
          type="email"
          className="input w-full"
          placeholder={t("emailPlaceholder")}
          autoComplete="username"
          autoFocus
          required
        />
      </AuthField>

      <AuthField label={t("passwordLabel")}>
        <input
          name="password"
          type="password"
          className="input w-full"
          placeholder={t("passwordPlaceholder")}
          autoComplete="current-password"
          required
        />
      </AuthField>

      {error && <AuthError message={error} />}

      <Button
        variant="primary"
        type="submit"
        loading={pending}
        className="w-full justify-center"
      >
        {pending ? t("submitting") : t("submit")}
      </Button>
    </form>
  );
}
