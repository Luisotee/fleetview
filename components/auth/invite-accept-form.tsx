"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useActionState, useEffect } from "react";
import { toast } from "sonner";

import { AuthError, AuthField } from "@/components/auth/auth-card";
import { Button } from "@/components/button";
import { acceptInviteAction, type ActionState } from "@/lib/actions/invites";

const INITIAL: ActionState = { ok: false };

export function InviteAcceptForm({ token, email }: { token: string; email: string }) {
  const t = useTranslations("Invite");
  const router = useRouter();
  const [state, formAction, pending] = useActionState(acceptInviteAction, INITIAL);

  useEffect(() => {
    if (state.ok) {
      toast.success(t("successToast"));
      router.push("/");
      router.refresh();
    }
  }, [state.ok, router, t]);

  return (
    <form action={formAction} className="space-y-3.5">
      <input type="hidden" name="token" value={token} />

      <AuthField label={t("emailLabel")}>
        <input className="input w-full font-mono opacity-70" value={email} readOnly tabIndex={-1} />
      </AuthField>

      <AuthField label={t("nameLabel")}>
        <input
          name="name"
          className="input w-full"
          placeholder={t("namePlaceholder")}
          autoComplete="name"
          required
        />
      </AuthField>

      <AuthField label={t("usernameLabel")}>
        <input
          name="username"
          className="input w-full"
          placeholder={t("usernamePlaceholder")}
          autoComplete="username"
          minLength={3}
          maxLength={30}
          required
        />
      </AuthField>

      <AuthField label={t("passwordLabel")}>
        <input
          name="password"
          type="password"
          className="input w-full"
          placeholder={t("passwordPlaceholder")}
          autoComplete="new-password"
          minLength={8}
          required
        />
      </AuthField>

      {state.error && <AuthError message={state.error} />}

      <Button variant="primary" type="submit" loading={pending} className="w-full justify-center">
        {pending ? t("submitting") : t("submit")}
      </Button>
    </form>
  );
}
