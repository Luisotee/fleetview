import "server-only";

import type { FleetBotView } from "@/components/fleet/bot-card";
import { getHealth, getOverview, tryBot } from "@/lib/bot-api";
import { getAuthorizedConnection, listVisibleBots } from "@/lib/access";
import type { Bot } from "@/lib/bots-shared";

/** Resolve one bot's live health + lifetime overview, fault-tolerant. */
export async function getBotView(bot: Bot): Promise<FleetBotView> {
  const conn = await getAuthorizedConnection(bot.id);
  if (!conn) {
    return { bot, status: "down", checks: null, overview: null };
  }
  const [health, overview] = await Promise.all([
    tryBot(() => getHealth(conn)),
    tryBot(() => getOverview(conn)),
  ]);

  if (!health.ok) {
    return { bot, status: "down", checks: null, overview: overview.ok ? overview.data : null };
  }
  return {
    bot,
    status: health.data.status,
    checks: {
      postgres: health.data.checks.postgres === "ok",
      redis: health.data.checks.redis === "ok",
    },
    overview: overview.ok ? overview.data : null,
  };
}

/** Assemble the fleet view for the bots the current user can see (in parallel). */
export async function getFleetViews(): Promise<FleetBotView[]> {
  const bots = await listVisibleBots();
  return Promise.all(bots.map(getBotView));
}

export type FleetSummary = {
  total: number;
  healthy: number;
  degraded: number;
  down: number;
  users: number;
  messages: number;
  docs: number;
};

export function summarize(views: FleetBotView[]): FleetSummary {
  const summary: FleetSummary = {
    total: views.length,
    healthy: 0,
    degraded: 0,
    down: 0,
    users: 0,
    messages: 0,
    docs: 0,
  };
  for (const v of views) {
    if (v.status === "healthy") summary.healthy += 1;
    else if (v.status === "degraded") summary.degraded += 1;
    else summary.down += 1;
    if (v.overview) {
      summary.users += v.overview.users;
      summary.messages += v.overview.messages;
      summary.docs += v.overview.knowledge_base_documents;
    }
  }
  return summary;
}
