"use server";

import { getTranslations } from "next-intl/server";
import { z } from "zod";

import { getBotConnectionOr404 } from "./_shared";
import { getMessages, getUsers, toFailure, type MessagesResponse, type UsersResponse } from "@/lib/bot-api";

const PageSchema = z.object({
  limit: z.number().int().min(1).max(200),
  offset: z.number().int().min(0).max(1_000_000),
});

async function invalidInput(): Promise<{ ok: false; error: string }> {
  const t = await getTranslations("Errors");
  return { ok: false, error: t("invalidInput") };
}

export type UsersResult = { ok: true; data: UsersResponse } | { ok: false; error: string };
export type MessagesResult = { ok: true; data: MessagesResponse } | { ok: false; error: string };

export async function loadUsersAction(
  botId: string,
  limit: number,
  offset: number,
): Promise<UsersResult> {
  if (!PageSchema.safeParse({ limit, offset }).success) return invalidInput();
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
  if (!PageSchema.safeParse({ limit, offset }).success) return invalidInput();
  try {
    const conn = await getBotConnectionOr404(botId);
    const data = await getMessages(conn, jid, { limit, offset });
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: toFailure(err).message };
  }
}
