"use server";

import { getTranslations } from "next-intl/server";
import { revalidatePath } from "next/cache";

import { deleteKb, getBotConnectionOr404, toFailure, uploadKb, uploadKbBatch } from "./_shared";
import { BotApiError, type BotConnection, type KbFileUploadResult } from "@/lib/bot-api";
import { KB_MAX_FILE_SIZE_BYTES } from "@/lib/bots-shared";
import { getCurrentUser } from "@/lib/current-user";
import { writeAudit } from "@/lib/registry";

export type KbResult = { ok: true; message: string } | { ok: false; error: string };

export type KbBatchResult =
  | { ok: true; accepted: number; rejected: number; results: KbFileUploadResult[] }
  | { ok: false; error: string };

/**
 * Sequential fallback for deployments that predate /knowledge-base/upload/batch:
 * upload one file at a time and shape the outcome like a batch response.
 */
async function uploadOneByOne(
  conn: BotConnection,
  files: File[],
): Promise<KbFileUploadResult[]> {
  const results: KbFileUploadResult[] = [];
  for (const file of files) {
    try {
      const res = await uploadKb(conn, file);
      results.push({
        filename: file.name,
        status: "accepted",
        document_id: res.document_id,
        message: res.message,
      });
    } catch (err) {
      // A single rejected PDF must not abort the rest of the batch, but a transport
      // failure means the bot is gone — let it propagate and fail the whole call.
      if (!(err instanceof BotApiError)) throw err;
      results.push({ filename: file.name, status: "rejected", error: toFailure(err).message });
    }
  }
  return results;
}

export async function uploadKbBatchAction(
  botId: string,
  formData: FormData,
): Promise<KbBatchResult> {
  const t = await getTranslations("Errors");
  const files = formData
    .getAll("files")
    .filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length === 0) {
    return { ok: false, error: t("pdfRequired") };
  }
  if (files.some((f) => !f.name.toLowerCase().endsWith(".pdf"))) {
    return { ok: false, error: t("pdfOnly") };
  }
  // The client filters oversize files too, but the action can't trust that.
  if (files.some((f) => f.size > KB_MAX_FILE_SIZE_BYTES)) {
    const tk = await getTranslations("Knowledge");
    return {
      ok: false,
      error: tk("fileTooLarge", { max: KB_MAX_FILE_SIZE_BYTES / (1024 * 1024) }),
    };
  }
  try {
    const conn = await getBotConnectionOr404(botId);
    let results: KbFileUploadResult[];
    try {
      results = (await uploadKbBatch(conn, files)).results;
    } catch (err) {
      if (err instanceof BotApiError && (err.status === 404 || err.status === 405)) {
        results = await uploadOneByOne(conn, files);
      } else {
        throw err;
      }
    }
    const accepted = results.filter((r) => r.status === "accepted").length;
    const user = await getCurrentUser();
    await writeAudit({
      botId,
      actor: user.email,
      action: "kb.upload_batch",
      meta: {
        count: results.length,
        accepted,
        rejected: results.length - accepted,
        filenames: results.map((r) => r.filename),
      },
    });
    revalidatePath(`/bots/${botId}/knowledge`);
    return { ok: true, accepted, rejected: results.length - accepted, results };
  } catch (err) {
    return { ok: false, error: toFailure(err).message };
  }
}

export async function deleteKbAction(botId: string, documentId: string): Promise<KbResult> {
  try {
    const conn = await getBotConnectionOr404(botId);
    const res = await deleteKb(conn, documentId);
    const user = await getCurrentUser();
    await writeAudit({ botId, actor: user.email, action: "kb.delete", meta: { document_id: documentId } });
    revalidatePath(`/bots/${botId}/knowledge`);
    return { ok: true, message: res.message };
  } catch (err) {
    return { ok: false, error: toFailure(err).message };
  }
}
