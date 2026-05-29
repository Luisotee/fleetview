"use client";

import { useLocale, useTranslations } from "next-intl";
import { useTransition } from "react";

import { Icon } from "@/components/icon";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { setLocale } from "@/lib/actions/locale";
import { locales, localeNames } from "@/lib/i18n-shared";

/**
 * Globe dropdown in the top bar. Writes the locale cookie via the setLocale
 * action; the action revalidates the root layout, so the whole tree re-renders
 * in the new language within the transition (no hard reload).
 */
export function LanguageSwitcher() {
  const active = useLocale();
  const t = useTranslations("TopBar");
  const [pending, startTransition] = useTransition();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={t("language")}
        disabled={pending}
        className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--fg-2)] transition-colors hover:bg-[rgba(255,255,255,0.04)] hover:text-[var(--fg-0)] data-[popup-open]:bg-[rgba(255,255,255,0.06)] data-[popup-open]:text-[var(--fg-0)] disabled:opacity-50"
      >
        <Icon name="globe" size={16} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[184px] p-1.5 shadow-lg">
        <DropdownMenuRadioGroup
          value={active}
          onValueChange={(value) => {
            startTransition(() => {
              void setLocale(value);
            });
          }}
        >
          {locales.map((locale) => (
            <DropdownMenuRadioItem
              key={locale}
              value={locale}
              className="cursor-pointer py-1.5 pl-2.5 pr-8 transition-colors aria-checked:font-medium aria-checked:text-[var(--acc)]"
            >
              {localeNames[locale]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
