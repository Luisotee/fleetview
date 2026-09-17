import "server-only";

import type { BotConnection } from "@/lib/bot-api";
import { getAuthorizedConnection } from "@/lib/access";

export {
  deletePrompt,
  deleteKb,
  deleteSetting,
  getSettings,
  logoutWhatsapp,
  patchSettings,
  putPrompt,
  toFailure,
  uploadKb,
  uploadKbBatch,
} from "@/lib/bot-api";
export type {
  BotApiFailure,
  BotConnection,
  KbBatchFileResult,
  KbBatchUploadResponse,
  Prompt,
  SettingValue,
  SettingsResponse,
} from "@/lib/bot-api";

/**
 * Resolve a bot connection (with decrypted key) the current user may reach, or
 * throw a friendly error. No access reads the same as "not found".
 */
export async function getBotConnectionOr404(botId: string): Promise<BotConnection> {
  const conn = await getAuthorizedConnection(botId);
  if (!conn) throw new Error("Bot not found in the registry");
  return conn;
}
