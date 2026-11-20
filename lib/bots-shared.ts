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
  /** The bot's prompt section key, or null for a whole-prompt version (the legacy editor). */
  section: string | null;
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
 * Max files a user may stage in one submission. The bot processes accepted documents
 * strictly sequentially, so a bigger batch just makes the wait longer; 20 keeps the
 * staged list readable and the queue honest.
 */
export const KB_MAX_BATCH_FILES = 20;

/**
 * Byte budget for the FILES carried by a single Server Action call. next.config.ts caps
 * a Server Action body at 55MB; the multipart envelope (a boundary plus
 * Content-Disposition/Content-Type headers per part, the botId arg, React's action
 * metadata) adds to the raw file bytes, so the budget sits below the cap. 45MB leaves
 * ~10MB of headroom so a full group never 413s.
 *
 * A single legal file LARGER than this (>45MB, <= KB_MAX_FILE_SIZE_BYTES) is still
 * allowed: packKbUploadGroups sends it alone, and 50MB + one envelope still fits.
 */
export const KB_UPLOAD_BUDGET_BYTES = 45 * 1024 * 1024;

/**
 * Max Server Action calls one submission may fan out into. The bot's batch route is
 * rate-limited to 5/minute keyed by CLIENT IP on the ai-boilerplate template and on
 * castanha (the `rate_limit_expensive` bucket — NOT additive with the 30/min global),
 * and FleetView presents ONE IP for the whole team. 4 leaves a request of slack for a
 * second operator uploading at the same time before anyone eats a 429.
 */
export const KB_MAX_UPLOAD_REQUESTS = 4;

/** Advisory ceiling for one submission (4 x 45MB), used only in hint/error copy. */
export const KB_MAX_SELECTION_BYTES = KB_UPLOAD_BUDGET_BYTES * KB_MAX_UPLOAD_REQUESTS;

/**
 * Stable identity for a staged file: de-duplicates repeated picks of the same file and
 * doubles as the React key and the result-attribution token round-tripped through the
 * Server Action.
 *
 * The two numeric fields come FIRST so the format is unambiguous: they are pure digits,
 * so the first two colons are always the real delimiters no matter what the filename
 * contains. (Name-first would let a filename containing the separator collide.)
 */
export function kbFileKey(file: { name: string; size: number; lastModified: number }): string {
  return `${file.size}:${file.lastModified}:${file.name}`;
}

/**
 * Split a staged selection into groups that each fit inside one Server Action body.
 *
 * First-fit DECREASING: the list is packed biggest-first because group count is exactly
 * what the bot's 5/min rate limit constrains, and an in-order pass wastes requests
 * ([30,20,30,20]MB needs 4 groups in order, 3 when sorted). The queue is still RENDERED
 * in the user's order — only the send order changes.
 *
 * Every already-open group is reconsidered for each item — that is what makes this first-fit
 * rather than next-fit. Only testing the current group would close groups prematurely and
 * cost real requests: [30,30,16,16,16,16,14,14]MB packs into 4 here but 5 under next-fit,
 * which would trip KB_MAX_UPLOAD_REQUESTS and block a legal 152MB upload outright.
 *
 * An over-budget-but-legal file (>45MB, <=50MB) is handled by the same rule with no special
 * case: no open group can fit it so it opens its own, and because that group is already over
 * budget nothing later fits into it either — it ends up alone, and 50MB plus one multipart
 * envelope still clears the 55MB body cap.
 *
 * Generic over a size accessor so this module stays free of DOM types and callers can pack
 * their own row objects rather than bare Files.
 */
export function packKbUploadGroups<T>(
  items: readonly T[],
  sizeOf: (item: T) => number,
  budgetBytes: number = KB_UPLOAD_BUDGET_BYTES,
): T[][] {
  const sorted = [...items].sort((a, b) => sizeOf(b) - sizeOf(a));
  const groups: { items: T[]; bytes: number }[] = [];
  for (const item of sorted) {
    const size = sizeOf(item);
    const fit = groups.find((g) => g.bytes + size <= budgetBytes);
    if (fit) {
      fit.items.push(item);
      fit.bytes += size;
    } else {
      groups.push({ items: [item], bytes: size });
    }
  }
  return groups.map((g) => g.items);
}
