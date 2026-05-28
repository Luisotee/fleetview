"use server";

import { getBotConnectionOr404 } from "./_shared";
import { getMessages, getUsers, toFailure, type MessagesResponse, type UsersResponse } from "@/lib/bot-api";

export type UsersResult = { ok: true; data: UsersResponse } | { ok: false; error: string };
export type MessagesResult = { ok: true; data: MessagesResponse } | { ok: false; error: string };

export async function loadUsersAction(
  botId: string,
  limit: number,
  offset: number,
): Promise<UsersResult> {
  try {
    const conn = await getBotConnectionOr404(botId);
    const data = await getUsers(conn, { limit, offset });
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: toFailure(err).message };
  }
}

export async function loadMessagesAction(
  botId: string,
  jid: string,
  limit: number,
  offset: number,
): Promise<MessagesResult> {
  try {
    const conn = await getBotConnectionOr404(botId);
    const data = await getMessages(conn, jid, { limit, offset });
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: toFailure(err).message };
  }
}
