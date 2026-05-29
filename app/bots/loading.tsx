import { BotShellSkeleton, OverviewSkeleton } from "@/components/bot/bot-skeletons";

/**
 * Boundary at the `bots` segment. It wraps `bots/[botId]/layout.tsx`, so it catches
 * that layout's own `await getBot` suspension on entry — showing this bot-shaped
 * skeleton instead of the fleet skeleton from the root `app/loading.tsx`. (The bot
 * overview's own `[botId]/loading.tsx` then covers the page-data load once the real
 * chrome has rendered.)
 */
export default function Loading() {
  return (
    <BotShellSkeleton>
      <OverviewSkeleton />
    </BotShellSkeleton>
  );
}
