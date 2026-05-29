/**
 * Client-safe i18n constants + types. NO server-only imports here, so both Server
 * and Client Components can use these (mirrors lib/bots-shared.ts). The locale
 * resolution that reads cookies/headers lives server-side in i18n/request.ts.
 */

export const locales = ["en", "es", "pt", "fr", "de", "it"] as const;
export type Locale = (typeof locales)[number];

export const defaultLocale: Locale = "en";

/** Cookie that persists the user's chosen locale (set by the setLocale action). */
export const LOCALE_COOKIE = "locale";

/** Endonyms — each language named in its own language, for the switcher. */
export const localeNames: Record<Locale, string> = {
  en: "English",
  es: "Español",
  pt: "Português",
  fr: "Français",
  de: "Deutsch",
  it: "Italiano",
};

export function isLocale(value: string): value is Locale {
  return (locales as readonly string[]).includes(value);
}
