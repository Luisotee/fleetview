"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { Button } from "@/components/button";

/** Re-runs the server render (re-fetches live health + overview for every bot). */
export function RefreshButton() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const t = useTranslations("Fleet");
  return (
    <Button
      variant="ghost"
      icon="refresh"
      onClick={() => startTransition(() => router.refresh())}
      loading={pending}
    >
      {pending ? t("refreshing") : t("refreshHealth")}
    </Button>
  );
}
