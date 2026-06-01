import { cookies, headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";

import { defaultLocale, isLocale, LOCALE_COOKIE, type Locale } from "@/lib/i18n-shared";

/**
 * Pick the best supported locale from an Accept-Language header. Self-contained
 * (no negotiator deps): rank entries by their q-value, then match each base tag
 * (e.g. "pt" from "pt-BR") against our supported locales.
 */
function negotiate(acceptLanguage: string | null): Locale {
  if (!acceptLanguage) return defaultLocale;
  const ranked = acceptLanguage
    .split(",")
    .map((part) => {
      const [tag, q] = part.trim().split(";q=");
      // No ";q=" → implicit 1; a malformed q (NaN) sinks to 0 rather than poisoning the sort.
      return { base: tag.split("-")[0].toLowerCase(), q: q ? Number(q) || 0 : 1 };
    })
    .sort((a, b) => b.q - a.q);
  for (const { base } of ranked) {
    if (isLocale(base)) return base;
  }
  return defaultLocale;
}

export default getRequestConfig(async () => {
  const cookieLocale = (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale: Locale =
    cookieLocale && isLocale(cookieLocale)
      ? cookieLocale
      : negotiate((await headers()).get("accept-language"));

  return {
    locale,
    messages: (await import(`../messages/${locale}.json`)).default,
    // A single request-time `now`, inherited by Server Components and the client
    // provider alike, so `useNow()`-based relative times don't hydration-mismatch.
    now: new Date(),
  };
});
