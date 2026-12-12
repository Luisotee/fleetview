"use server";

import { getTranslations } from "next-intl/server";
import { revalidatePath } from "next/cache";

import {
  deleteKb,
  getBotConnectionOr404,
  toFailure,
  uploadKb,
  uploadKbBatch,
  type BotApiFailure,
  type BotConnection,
  type KbBatchFileResult,
  type KbBatchUploadResponse,
} from "./_shared";
import { getCurrentUser } from "@/lib/current-user";
import { KB_MAX_BATCH_FILES, KB_MAX_FILE_SIZE_BYTES } from "@/lib/bots-shared";
import { getAuthorizedConnection } from "@/lib/access";
import { writeAudit } from "@/lib/registry";
import { db } from "@/lib/db";
import { botAccess, bots, user } from "@/lib/db/schema";
import { and, eq } from "drizzle-orm";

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
  /** "unsent" = never reached the bot, so it is safe to re-queue verbatim. */
  status: "accepted" | "rejected" | "unsent";
  documentId: string | null;
  /** The bot's human-readable rejection reason; null when accepted or unsent. */
  error: string | null;
};

/**
 * What the client should do with the group it just tried to send.
 *
 * - `retry`   — the request provably never landed (429, 5xx, refused connection). Re-queue.
 * - `terminal`— it landed and was refused for a reason re-sending cannot fix, or we rejected
 *               it before sending. Mark the rows failed; retrying just loops.
 * - `unknown` — we stopped waiting. The bot may have committed everything. Do NOT re-send
 *               blindly: the template and castanha mint a fresh uuid4 per file with no
 *               content-hash de-duplication, so a retry really does create duplicates.
 */
export type KbBatchDisposition = "retry" | "terminal" | "unknown";

export type KbBatchResult =
  | { ok: true; accepted: number; rejected: number; outcomes: KbUploadOutcome[] }
  | { ok: false; error: string; disposition: KbBatchDisposition };

/**
 * Attribute per-file results back to the rows the client staged. The batch route appends
 * exactly one result per submitted file, in submission order, so index alignment is the
 * contract. If a fork ever returns a different count, fall back to consuming results by
 * filename in order so we degrade to "mostly right" instead of losing every row's status.
 *
 * The filename fallback compares case-insensitively: pdfPartName() lowercases the extension
 * on the wire, so the bot echoes "Report.pdf" for a file we staged as "Report.PDF". An exact
 * comparison would fail for precisely the files pdfPartName exists to rescue.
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
      const at = pool.findIndex((r) => r.filename.toLowerCase() === name.toLowerCase());
      if (at >= 0) result = pool.splice(at, 1)[0];
    }
    // No result means the file was never attempted (the sequential fallback halted before
    // reaching it). That is "unsent", not "rejected" — rejected is terminal in the UI and
    // would force the operator to re-pick a file we simply never sent.
    if (!result) {
      return { key, filename: name, status: "unsent" as const, documentId: null, error: null };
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

type BotFingerprint = { baseUrl: string; apiKeyCiphertext: string; apiKeyIv: string; apiKeyAuthTag: string };

async function stillAuthorized(
  botId: string,
  userId: string,
  fingerprint: BotFingerprint,
): Promise<boolean> {
  const [bot] = await db
    .select({
      baseUrl: bots.baseUrl,
      apiKeyCiphertext: bots.apiKeyCiphertext,
      apiKeyIv: bots.apiKeyIv,
      apiKeyAuthTag: bots.apiKeyAuthTag,
    })
    .from(bots)
    .where(eq(bots.id, botId))
    .limit(1);
  if (
    !bot ||
    bot.baseUrl !== fingerprint.baseUrl ||
    bot.apiKeyCiphertext !== fingerprint.apiKeyCiphertext ||
    bot.apiKeyIv !== fingerprint.apiKeyIv ||
    bot.apiKeyAuthTag !== fingerprint.apiKeyAuthTag
  ) {
    return false;
  }
  const [u] = await db.select({ role: user.role }).from(user).where(eq(user.id, userId)).limit(1);
  if (u?.role === "admin") return true;
  const [grant] = await db
    .select({ botId: botAccess.botId })
    .from(botAccess)
    .where(and(eq(botAccess.userId, userId), eq(botAccess.botId, botId)))
    .limit(1);
  return Boolean(grant);
}

/**
 * Deployment-drift insurance for a bot that predates the batch route: send the files one at a
 * time through /knowledge-base/upload and synthesize the batch shape, so the action's contract
 * with the client never changes.
 *
 * Sequential rather than Promise.all — not for rate-limit reasons (slowapi keys per client IP
 * AND URL path, so this route has its own budget, separate from the batch route's) but because
 * a bot that is already failing should not be hammered, and because sequential gives ordered
 * partial success: the operator can see exactly how far we got.
 *
 * Stops at the first 429 or transport fault and leaves the remainder UNSENT (absent from
 * `results`, which zipOutcomes turns into "unsent") rather than fabricating rejections for
 * files nobody tried. A per-file 4xx does not stop the run — one malformed PDF should not
 * abandon the other nineteen.
 */
async function uploadKbSequentially(
  conn: BotConnection,
  files: File[],
  recheck?: () => Promise<boolean>,
): Promise<KbBatchUploadResponse> {
  const results: KbBatchFileResult[] = [];
  for (const file of files) {
    if (recheck) {
      let ok = false;
      try {
        ok = await recheck();
      } catch {
        ok = false;
      }
      if (!ok) break;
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
      const fatal =
        failure.kind === "unreachable" || (failure.kind === "http" && failure.status === 429);
      if (fatal) break;
      results.push({
        filename: file.name,
        status: "rejected",
        document_id: null,
        message: null,
        error: failure.message,
      });
    }
  }
  const accepted = results.filter((r) => r.status === "accepted").length;
  return {
    total_files: files.length,
    accepted,
    rejected: results.length - accepted,
    results,
    message: "",
  };
}

const AUDIT_MAX_FILES = 100;
const AUDIT_MAX_STRING = 200;

/** Bot-returned strings go into the audit log: cap their length. */
function capAudit(value: string | null | undefined): string | null {
  return value == null ? null : value.slice(0, AUDIT_MAX_STRING);
}

/** Map a transport/HTTP failure onto what the client should do about it. */
function dispositionOf(failure: BotApiFailure): KbBatchDisposition {
  if (failure.kind === "unreachable") return failure.timedOut ? "unknown" : "retry";
  if (failure.kind === "contract") return "terminal";
  if (failure.status === 429) return "retry";
  if (failure.status !== undefined && failure.status >= 500) return "retry";
  return "terminal";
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
  const reject = (error: string): KbBatchResult => ({ ok: false, error, disposition: "terminal" });

  if (!botId?.trim()) return reject(t("missingBotId"));

  // Snapshot the bot fingerprint BEFORE resolving conn (and long before the
  // ~112s batch call): the sequential fallback rechecks every file against
  // this snapshot, so a re-point or re-key at any point after it fails closed
  // instead of passing with conn's older URL/key.
  let botFingerprint: BotFingerprint | null = null;
  let meId: string | null = null;
  try {
    const [bot] = await db
      .select({
        baseUrl: bots.baseUrl,
        apiKeyCiphertext: bots.apiKeyCiphertext,
        apiKeyIv: bots.apiKeyIv,
        apiKeyAuthTag: bots.apiKeyAuthTag,
      })
      .from(bots)
      .where(eq(bots.id, botId))
      .limit(1);
    botFingerprint = bot ?? null;
    meId = (await getCurrentUser()).id;
  } catch {
    botFingerprint = null;
    meId = null;
  }

  // Authorize first, so an unauthorized caller causes no parsing or validation work. Resolved
  // outside the try rather than via getBotConnectionOr404: that helper throws a plain Error,
  // which toFailure would mislabel as a transport fault and mark retryable.
  const conn = await getAuthorizedConnection(botId);
  if (!conn) return reject(t("botNotFound"));

  const files = formData.getAll("files").filter((v): v is File => v instanceof File);
  const keys = formData.getAll("keys").map(String);

  // A Server Action is a public HTTP endpoint: re-check every rule the client enforces,
  // never trust that the browser did the filtering. All of these are terminal — re-sending
  // the identical payload cannot change the answer.
  if (files.length === 0 || files.length !== keys.length) return reject(t("pdfRequired"));
  if (new Set(keys).size !== keys.length) return reject(t("invalidInput"));
  if (files.length > KB_MAX_BATCH_FILES) {
    return reject(tk("tooManyFiles", { max: KB_MAX_BATCH_FILES, count: files.length }));
  }
  for (const file of files) {
    if (file.size === 0) return reject(tk("emptyFile"));
    if (!/\.pdf$/i.test(file.name)) return reject(t("pdfOnly"));
    if (!(await file.slice(0, 1024).text()).includes("%PDF-")) return reject(t("pdfOnly"));
    if (file.size > KB_MAX_FILE_SIZE_BYTES) {
      return reject(tk("fileTooLarge", { max: KB_MAX_FILE_SIZE_BYTES / (1024 * 1024) }));
    }
  }

  let res: KbBatchUploadResponse;
  try {
    res = await uploadKbBatch(conn, files);
  } catch (err) {
    const failure = toFailure(err);
    // A deployment predating the batch route answers 404 (no such route) or 405 (path known,
    // method mismatch behind a proxy). Anything else is a real failure.
    if (failure.kind !== "http" || (failure.status !== 404 && failure.status !== 405)) {
      const disposition = dispositionOf(failure);
      // Never surface the raw transport string ("...timed out after 112500ms") — the copy
      // has to tell the operator whether re-sending is safe.
      if (disposition === "unknown") return { ok: false, error: tk("uploadInterrupted"), disposition };
      if (failure.status === 429) return { ok: false, error: tk("rateLimited"), disposition };
      // Something upstream (host proxy / CDN) capped the body before the bot saw it.
      if (failure.status === 413) return { ok: false, error: tk("batchTooLarge"), disposition };
      return { ok: false, error: failure.message, disposition };
    }
    try {
      res = await uploadKbSequentially(conn, files, async () =>
        botFingerprint && meId ? stillAuthorized(botId, meId, botFingerprint) : false,
      );
    } catch (fallbackErr) {
      const fallbackFailure = toFailure(fallbackErr);
      return { ok: false, error: fallbackFailure.message, disposition: dispositionOf(fallbackFailure) };
    }
  }

  // ── The bot has committed: files are on disk and rows are written. Nothing past this
  // line may turn the result into ok:false. A false failure here makes the client re-queue
  // an upload that already succeeded, and neither the template nor castanha de-duplicates,
  // so the retry would create genuine duplicate documents and duplicate chunks. ──
  try {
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
        files: res.results.slice(0, AUDIT_MAX_FILES).map((r) => ({
          filename: capAudit(r.filename),
          status: r.status,
          document_id: capAudit(r.document_id),
          error: capAudit(r.error),
        })),
      },
    });
  } catch (err) {
    // Losing the audit row is bad, but reporting a committed upload as failed is worse.
    console.error("kb.upload.batch: audit write failed after a committed upload", err);
  }

  // Deliberately NO revalidatePath here. Next 16's docs are explicit that in a Server
  // Function it "Updates the UI immediately" — it re-renders the whole tree from the root,
  // layout included, and this action is invoked once per group. Four groups would mean four
  // full re-renders, each doing a DB read, an AES decrypt and its own bot round-trip: the
  // exact cost app/api/bots/[botId]/kb/route.ts exists to avoid. The client performs one
  // router.refresh() after the entire submission instead, and the page is force-dynamic, so
  // there is no server-side cache entry left stale by omitting it.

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
}

export async function deleteKbAction(botId: string, documentId: string): Promise<KbResult> {
  try {
    const conn = await getBotConnectionOr404(botId);
    const res = await deleteKb(conn, documentId);
    const user = await getCurrentUser();
    await writeAudit({ botId, actor: user.email, action: "kb.delete", meta: { document_id: documentId } });
    // Single invocation, no fan-out — the immediate re-render is exactly what we want here.
    revalidatePath(`/bots/${botId}/knowledge`);
    return { ok: true, message: res.message };
  } catch (err) {
    return { ok: false, error: toFailure(err).message };
  }
}
