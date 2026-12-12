"use server";

import { getTranslations } from "next-intl/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getBotConnectionOr404 } from "./_shared";
import {
  BroadcastAudienceSchema,
  BroadcastPlatformSchema,
  BroadcastRecipientStatusSchema,
  controlBroadcast,
  createBroadcast,
  getBroadcast,
  getBroadcastRecipients,
  listBroadcasts,
  previewBroadcast,
  toFailure,
  type Broadcast,
  type BroadcastControl,
  type BroadcastPreviewResponse,
  type BroadcastRecipientsResponse,
  type BroadcastsResponse,
} from "@/lib/bot-api";
import { getCurrentUser } from "@/lib/current-user";
import { writeAudit } from "@/lib/registry";

/** Mirrors the bot's BroadcastCreateRequest.text max_length. */
const MAX_TEXT = 3500;

const TargetSchema = z.object({
  audience: BroadcastAudienceSchema,
  // Omitted = every reachable chat client (the bot resolves it).
  platforms: z.array(BroadcastPlatformSchema).min(1).optional(),
});

const CreateSchema = TargetSchema.extend({
  text: z.string().trim().min(1).max(MAX_TEXT),
  idempotencyKey: z.uuid(),
});

const PageSchema = z.object({
  limit: z.number().int().min(1).max(200),
  offset: z.number().int().min(0).max(1_000_000),
});

export type BroadcastResult = { ok: true; broadcast: Broadcast } | { ok: false; error: string };
export type PreviewResult = { ok: true; preview: BroadcastPreviewResponse } | { ok: false; error: string };
export type BroadcastsResult = { ok: true; data: BroadcastsResponse } | { ok: false; error: string };
export type RecipientsResult =
  | { ok: true; data: BroadcastRecipientsResponse }
  | { ok: false; error: string };
/**
 * `unknown` = we stopped waiting after the request went out, so the bot may have created
 * the broadcast. The client must not treat it as a failure to re-send with a new key; it
 * refreshes the list (a retry with the SAME key is safe — the bot replays it).
 */
export type CreateBroadcastResult =
  | { ok: true; broadcast: Broadcast }
  | { ok: false; error: string; unknown?: boolean };

async function invalidInput(): Promise<{ ok: false; error: string }> {
  const t = await getTranslations("Errors");
  return { ok: false, error: t("invalidInput") };
}

export async function previewBroadcastAction(botId: string, input: unknown): Promise<PreviewResult> {
  const parsed = TargetSchema.safeParse(input);
  if (!parsed.success) return invalidInput();
  try {
    const conn = await getBotConnectionOr404(botId);
    return { ok: true, preview: await previewBroadcast(conn, parsed.data) };
  } catch (err) {
    return { ok: false, error: toFailure(err).message };
  }
}

export async function createBroadcastAction(
  botId: string,
  input: unknown,
): Promise<CreateBroadcastResult> {
  const parsed = CreateSchema.safeParse(input);
  if (!parsed.success) return invalidInput();
  const { text, audience, platforms, idempotencyKey } = parsed.data;
  try {
    const conn = await getBotConnectionOr404(botId);
    const broadcast = await createBroadcast(conn, {
      text,
      audience,
      platforms,
      idempotency_key: idempotencyKey,
    });
    const user = await getCurrentUser();
    await writeAudit({
      botId,
      actor: user.email,
      action: "broadcast.create",
      meta: {
        broadcastId: broadcast.id,
        audience: broadcast.audience,
        platforms: broadcast.platforms,
        recipients: broadcast.counts.pending,
        textLength: broadcast.text.length,
      },
    });
    revalidatePath(`/bots/${botId}/broadcasts`);
    return { ok: true, broadcast };
  } catch (err) {
    const failure = toFailure(err);
    return { ok: false, error: failure.message, unknown: failure.timedOut === true };
  }
}

export async function controlBroadcastAction(
  botId: string,
  broadcastId: string,
  action: BroadcastControl,
): Promise<BroadcastResult> {
  if (!broadcastId || !["pause", "resume", "cancel"].includes(action)) return invalidInput();
  try {
    const conn = await getBotConnectionOr404(botId);
    const broadcast = await controlBroadcast(conn, broadcastId, action);
    const user = await getCurrentUser();
    await writeAudit({
      botId,
      actor: user.email,
      action: `broadcast.${action}`,
      meta: { broadcastId },
    });
    revalidatePath(`/bots/${botId}/broadcasts`);
    return { ok: true, broadcast };
  } catch (err) {
    // A 409 carries the bot's reason, e.g. "Another broadcast is already queued or running".
    return { ok: false, error: toFailure(err).message };
  }
}

// ── Reads (client polling / paging; no audit) ────────────────────────────────

export async function getBroadcastAction(botId: string, broadcastId: string): Promise<BroadcastResult> {
  try {
    const conn = await getBotConnectionOr404(botId);
    return { ok: true, broadcast: await getBroadcast(conn, broadcastId) };
  } catch (err) {
    return { ok: false, error: toFailure(err).message };
  }
}

export async function listBroadcastsAction(
  botId: string,
  limit: number,
  offset: number,
): Promise<BroadcastsResult> {
  if (!PageSchema.safeParse({ limit, offset }).success) return invalidInput();
  try {
    const conn = await getBotConnectionOr404(botId);
    return { ok: true, data: await listBroadcasts(conn, { limit, offset }) };
  } catch (err) {
    return { ok: false, error: toFailure(err).message };
  }
}

export async function listRecipientsAction(
  botId: string,
  broadcastId: string,
  status: string | null,
  limit: number,
  offset: number,
): Promise<RecipientsResult> {
  const parsedStatus = status === null ? undefined : BroadcastRecipientStatusSchema.safeParse(status);
  if (parsedStatus && !parsedStatus.success) return invalidInput();
  if (!PageSchema.safeParse({ limit, offset }).success) return invalidInput();
  try {
    const conn = await getBotConnectionOr404(botId);
    const data = await getBroadcastRecipients(conn, broadcastId, {
      status: parsedStatus?.data,
      limit,
      offset,
    });
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: toFailure(err).message };
  }
}
