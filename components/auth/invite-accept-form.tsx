"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";

import { AuthError, AuthField } from "@/components/auth/auth-card";
import { Button } from "@/components/button";
import { acceptInviteAction, type ActionState } from "@/lib/actions/invites";

const INITIAL: ActionState = { ok: false };

// On success acceptInviteAction redirects to "/" server-side (it signs the new
// member in), so this form only needs to surface validation/sign-up errors.
export function InviteAcceptForm({ token, email }: { token: string; email: string }) {
  const t = useTranslations("Invite");
  const [state, formAction, pending] = useActionState(acceptInviteAction, INITIAL);

  return (
    <form action={formAction} className="space-y-3.5">
      <input type="hidden" name="token" value={token} />

      <AuthField label={t("emailLabel")}>
        {/* autoComplete="username" so password managers save the email, the login. */}
        <input
          className="input w-full font-mono opacity-70"
          value={email}
          autoComplete="username"
          readOnly
          tabIndex={-1}
        />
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

      <AuthField label={t("usernameLabel")} hint={t("usernameHint")}>
        <input
          name="username"
          className="input w-full"
          placeholder={t("usernamePlaceholder")}
          autoComplete="off"
          pattern="[A-Za-z0-9_.]+"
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
