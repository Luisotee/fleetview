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

export const PROMPT_VERSION_ACTIONS = ["save", "revert", "restore"] as const;
export type PromptVersionAction = (typeof PROMPT_VERSION_ACTIONS)[number];

/**
 * Client-safe prompt version snapshot. Prompt content is not secret, so it is
 * safe to send to the browser (the editor already holds the live prompt). The
 * diff modal renders straight from this — no extra round-trip.
 */
export type PromptVersion = {
  id: string;
  botId: string;
  version: number;
  content: string;
  isOverridden: boolean;
  action: PromptVersionAction;
  note: string | null;
  author: string;
  createdAt: string;
};

/**
 * Max KB file size (50MB) — the real, user-facing limit, enforced here client-side
 * and by the bot's kb_max_file_size_mb default. The Server Action body cap in
 * next.config.ts sits intentionally *above* this (it measures the larger multipart
 * body, not the file), so don't raise this to match it.
 */
export const KB_MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024;

/**
 * Client-side chunking budget for a multi-file upload. A batch is split into
 * sub-batches whose combined size stays under this, so each Server Action request
 * stays comfortably below the 55MB bodySizeLimit in next.config.ts (the multipart
 * envelope makes the body larger than the sum of the files). A single file bigger
 * than this but under KB_MAX_FILE_SIZE_BYTES still gets a chunk of its own.
 */
export const KB_MAX_BATCH_BYTES = 45 * 1024 * 1024;

/** Cap on files per request, so a chunk of tiny PDFs can't become a 500-part body. */
export const KB_MAX_BATCH_FILES = 20;
