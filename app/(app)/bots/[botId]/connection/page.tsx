import { notFound } from "next/navigation";

import { Connection } from "@/components/bot/connection";
import { getBot, hasBaileys } from "@/lib/registry";

export const dynamic = "force-dynamic";

export default async function ConnectionPage({ params }: { params: Promise<{ botId: string }> }) {
  const { botId } = await params;
  const bot = await getBot(botId);
  if (!bot) notFound();

  return <Connection botId={botId} botName={bot.name} channels={bot.channels} canPair={hasBaileys(bot)} />;
}
