"use server";

import { getTranslations } from "next-intl/server";
import { revalidatePath } from "next/cache";

import {
  deleteKb,
  getBotConnectionOr404,
  toFailure,
  uploadKb,
  uploadKbBatch,
  type BotConnection,
  type KbBatchFileResult,
  type KbBatchUploadResponse,
} from "./_shared";
import { getCurrentUser } from "@/lib/current-user";
import { KB_MAX_BATCH_FILES, KB_MAX_FILE_SIZE_BYTES } from "@/lib/bots-shared";
import { writeAudit } from "@/lib/registry";

export type KbResult = { ok: true; message: string } | { ok: false; error: string };

/** One file's fate, addressed by the client's own staging key. */
export type KbUploadOutcome = {
  /**
   * The kbFileKey() the client staged this file under. Echoed back because the bot's
   * results identify a file only by `filename`, and two staged files can legitimately
   * share a name (same name in different folders → different size or mtime → not
   * de-duplicated). Matching on filename would mis-attribute them.
   */
  key: string;
  filename: string;
  status: "accepted" | "rejected";
  documentId: string | null;
  /** The bot's human-readable rejection reason; null when accepted. */
  error: string | null;
};

export type KbBatchResult =
  | { ok: true; accepted: number; rejected: number; outcomes: KbUploadOutcome[] }
  /** `retryable` = the whole group can be re-sent verbatim once the cause clears. */
  | { ok: false; error: string; retryable: boolean };

/**
 * Attribute per-file results back to the rows the client staged. The batch route appends
 * exactly one result per submitted file, in submission order, so index alignment is the
 * contract. If a fork ever returns a different count, fall back to consuming results by
 * filename in order so we degrade to "mostly right" instead of losing every row's status.
 */
function zipOutcomes(
  keys: string[],
  names: string[],
  results: KbBatchFileResult[],
): KbUploadOutcome[] {
  const aligned = results.length === keys.length;
  const pool = [...results];
  return keys.map((key, i) => {
    const name = names[i];
    let result: KbBatchFileResult | undefined;
    if (aligned) {
      result = results[i];
    } else {
      const at = pool.findIndex((r) => r.filename === name);
      if (at >= 0) result = pool.splice(at, 1)[0];
    }
    if (!result) {
      return { key, filename: name, status: "rejected" as const, documentId: null, error: null };
    }
    return {
      key,
      filename: name,
      status: result.status,
      documentId: result.document_id ?? null,
      error: result.status === "rejected" ? (result.error ?? null) : null,
    };
  });
}

/**
 * Deployment-drift insurance for a bot that predates the batch route: send the files one
 * at a time through /knowledge-base/upload and synthesize the batch shape, so the action's
 * contract with the client never changes.
 *
 * Sequential, not Promise.all: the single-file route shares the SAME 5/min rate-limit
 * bucket, and serialising at least lets the first few land. A 429 mid-run stops the loop
 * and marks the remainder rejected rather than rethrowing — rethrowing would discard the
 * files that already succeeded, and a retry would double-upload them on bots without hash
 * de-duplication.
 */
async function uploadKbSequentially(
  conn: BotConnection,
  files: File[],
  rateLimitMessage: string,
): Promise<KbBatchUploadResponse> {
  const results: KbBatchFileResult[] = [];
  let halted = false;
  for (const file of files) {
    if (halted) {
      results.push({
        filename: file.name,
        status: "rejected",
        document_id: null,
        message: null,
        error: rateLimitMessage,
      });
      continue;
    }
    try {
      const one = await uploadKb(conn, file);
      results.push({
        filename: file.name,
        status: "accepted",
        document_id: one.document_id,
        message: one.message,
        error: null,
      });
    } catch (err) {
      const failure = toFailure(err);
      if (failure.kind === "http" && failure.status === 429) halted = true;
      results.push({
        filename: file.name,
        status: "rejected",
        document_id: null,
        message: null,
        error: halted ? rateLimitMessage : failure.message,
      });
    }
  }
  const accepted = results.filter((r) => r.status === "accepted").length;
  return {
    total_files: files.length,
    accepted,
    rejected: files.length - accepted,
    results,
    message: "",
  };
}

/**
 * Upload one GROUP of PDFs. The client splits a selection into groups that each fit under
 * next.config.ts's serverActions.bodySizeLimit and calls this once per group, so a single
 * user gesture can produce up to KB_MAX_UPLOAD_REQUESTS calls.
 *
 * FormData contract: N `files` parts and N `keys` parts, index-aligned. The `keys` are the
 * client's kbFileKey() tokens — see KbUploadOutcome.
 */
export async function uploadKbBatchAction(
  botId: string,
  formData: FormData,
): Promise<KbBatchResult> {
  const t = await getTranslations("Errors");
  const tk = await getTranslations("Knowledge");

  if (!botId?.trim()) return { ok: false, error: t("missingBotId"), retryable: false };

  const files = formData.getAll("files").filter((v): v is File => v instanceof File);
  const keys = formData.getAll("keys").map(String);

  // A Server Action is a public HTTP endpoint: re-check every rule the client enforces,
  // never trust that the browser did the filtering.
  if (files.length === 0 || files.length !== keys.length || files.length > KB_MAX_BATCH_FILES) {
    return { ok: false, error: t("pdfRequired"), retryable: false };
  }
  for (const file of files) {
    if (file.size === 0) return { ok: false, error: tk("emptyFile"), retryable: false };
    if (!/\.pdf$/i.test(file.name)) return { ok: false, error: t("pdfOnly"), retryable: false };
    if (file.size > KB_MAX_FILE_SIZE_BYTES) {
      return {
        ok: false,
        error: tk("fileTooLarge", { max: KB_MAX_FILE_SIZE_BYTES / (1024 * 1024) }),
        retryable: false,
      };
    }
  }

  try {
    const conn = await getBotConnectionOr404(botId);

    let res: KbBatchUploadResponse;
    try {
      res = await uploadKbBatch(conn, files);
    } catch (err) {
      const failure = toFailure(err);
      // A deployment predating the batch route answers 404 (no such route) or 405 (path
      // known, method mismatch behind a proxy). Anything else is a real failure and must
      // propagate to the mapping below.
      if (failure.kind === "http" && (failure.status === 404 || failure.status === 405)) {
        res = await uploadKbSequentially(conn, files, tk("rateLimited"));
      } else {
        throw err;
      }
    }

    const user = await getCurrentUser();
    // ONE audit row per group, not per file: the per-file detail lives in `files`, which
    // keeps the log readable and still gives full forensics. No key material, per the
    // audit-meta invariant.
    await writeAudit({
      botId,
      actor: user.email,
      action: "kb.upload.batch",
      meta: {
        total: res.total_files,
        accepted: res.accepted,
        rejected: res.rejected,
        files: res.results.map((r) => ({
          filename: r.filename,
          status: r.status,
          document_id: r.document_id ?? null,
          error: r.error ?? null,
        })),
      },
    });

    // Fires once per group (up to KB_MAX_UPLOAD_REQUESTS times per submission). Harmless
    // — it only marks the path stale — and the action cannot know which group is last.
    revalidatePath(`/bots/${botId}/knowledge`);

    return {
      ok: true,
      accepted: res.accepted,
      rejected: res.rejected,
      outcomes: zipOutcomes(
        keys,
        files.map((f) => f.name),
        res.results,
      ),
    };
  } catch (err) {
    const failure = toFailure(err);
    if (failure.kind === "http" && failure.status === 429) {
      // The batch route is 5 req/min per client IP on the template and castanha, and
      // FleetView is one IP for the whole team. Surface a wait-and-retry message rather
      // than the raw "Rate limit exceeded: 5 per 1 minute", and flag it retryable so the
      // client leaves the group staged.
      return { ok: false, error: tk("rateLimited"), retryable: true };
    }
    if (failure.kind === "http" && failure.status === 413) {
      // Something upstream (host proxy / CDN) capped the body before the bot saw it.
      return { ok: false, error: tk("batchTooLarge"), retryable: false };
    }
    return { ok: false, error: failure.message, retryable: failure.kind === "unreachable" };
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
