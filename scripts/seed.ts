import { config } from "dotenv";

import type { Channel } from "../lib/registry";

config({ path: ".env.local" });

/**
 * Seeds one bot into the registry from SEED_BOT_* env vars (see .env.local.example).
 * The API key is encrypted at rest by createBot(). Run with: `pnpm seed`.
 *
 * Imports are deferred until after dotenv loads so DATABASE_URL / FLEETVIEW_MASTER_KEY
 * are available when the db/crypto modules initialise.
 */
async function main() {
  const { createBot, isChannel } = await import("../lib/registry");

  const name = process.env.SEED_BOT_NAME;
  const baseUrl = process.env.SEED_BOT_URL;
  const apiKey = process.env.SEED_BOT_KEY;

  if (!name || !baseUrl || !apiKey) {
    throw new Error(
      "Set SEED_BOT_NAME, SEED_BOT_URL and SEED_BOT_KEY in .env.local before seeding.",
    );
  }

  const channels = (process.env.SEED_BOT_CHANNELS ?? "whatsapp")
    .split(",")
    .map((c) => c.trim())
    .filter(isChannel) as Channel[];

  const bot = await createBot({
    name,
    baseUrl,
    apiKey,
    channels: channels.length ? channels : ["whatsapp"],
    description: process.env.SEED_BOT_DESCRIPTION || null,
    createdBy: "seed-script",
  });

  console.log(`✓ Seeded bot "${bot.name}" (${bot.id}) → ${bot.baseUrl}`);
  console.log(`  channels: ${bot.channels.join(", ") || "(none)"}`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  });
