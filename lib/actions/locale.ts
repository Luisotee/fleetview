"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";

import { isLocale, LOCALE_COOKIE } from "@/lib/i18n-shared";

/**
 * Persist the user's language choice. This is a personal UI preference, not a
 * fleet mutation, so — unlike the other actions — it writes no audit row.
 *
 * The cookie takes effect on the next render; the client calls this inside a
 * transition and `revalidatePath("/", "layout")` re-renders every route under
 * the root layout in the new locale.
 */
export async function setLocale(locale: string): Promise<{ ok: boolean }> {
  if (!isLocale(locale)) return { ok: false };

  (await cookies()).set(LOCALE_COOKIE, locale, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365, // 1 year
    sameSite: "lax",
  });
  revalidatePath("/", "layout");
  return { ok: true };
}
