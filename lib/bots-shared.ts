/**
 * Client-safe bot constants + types. NO server-only imports here, so both Server
 * and Client Components can use these (the registry service in lib/registry.ts is
 * server-only and re-exports these for server-side convenience).
 */

export const CHANNELS = ["whatsapp", "whatsapp-cloud", "telegram"] as const;
export type Channel = (typeof CHANNELS)[number];

export function isChannel(value: string): value is Channel {
  return (CHANNELS as readonly string[]).includes(value);
}

/** Client-safe bot shape. NEVER contains the API key or ciphertext. */
export type Bot = {
  id: string;
  name: string;
  baseUrl: string;
  channels: Channel[];
  avatarColor: string;
  description: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};

/** True when the bot has a Baileys WhatsApp client and so supports QR pairing. */
export function hasBaileys(bot: Pick<Bot, "channels">): boolean {
  return bot.channels.includes("whatsapp");
}
