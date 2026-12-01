import type { LlamaCredits } from "@/lib/bot-api/schemas";

/**
 * Low = the balance is at or under the bot's own reserve (the level where it stops spending
 * LlamaParse credits on uploads). `remaining` 0 is low too. An unknown balance (null/absent)
 * is not "low": there is nothing to warn about.
 */
export function isLlamaCreditsLow(credits: LlamaCredits | null | undefined): boolean {
  return !!credits && credits.remaining <= credits.reserve;
}
