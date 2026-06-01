import { OverviewSkeleton } from "@/components/bot/bot-skeletons";

/** Overview tab placeholder — content only (the real chrome is already rendered by
 *  the bot layout at this point). Shares OverviewSkeleton with app/bots/loading.tsx
 *  so the content region doesn't reflow when the shell skeleton hands off. */
export default function Loading() {
  return <OverviewSkeleton />;
}
