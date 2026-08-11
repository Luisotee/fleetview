"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { IconButton } from "@/components/button";
import { Modal } from "@/components/modal";
import { KPI, MiniStat, StatusBadge } from "@/components/primitives";
import { deleteKbAction, uploadKbBatchAction } from "@/lib/actions/kb";
import type { KbDocument } from "@/lib/bot-api";
import {
  KB_MAX_BATCH_FILES,
  KB_MAX_FILE_SIZE_BYTES,
  KB_MAX_SELECTION_BYTES,
  KB_MAX_UPLOAD_REQUESTS,
  kbFileKey,
  packKbUploadGroups,
} from "@/lib/bots-shared";

/** Poll cadence while documents are still being ingested. 12s => 5 req/min/tab, which
 *  leaves ample room in the bot's 30/min per-IP budget for other pages and operators. */
const KB_POLL_MS = 12_000;
/** ~10 minutes. A document wedged in "processing" (bot died mid-parse) must not poll
 *  forever, and a forgotten open tab must not spend the bot's request budget all day. */
const KB_POLL_MAX_TICKS = 50;

const MAX_FILE_MB = KB_MAX_FILE_SIZE_BYTES / (1024 * 1024);

/**
 * "unknown" is the outcome of a request we stopped waiting on. The files may well have been
 * ingested, so the row is deliberately NOT re-queued — on bots without content de-duplication
 * a blind retry creates duplicate documents. The operator checks the table below and decides.
 */
type QueueStatus = "queued" | "uploading" | "accepted" | "rejected" | "unknown";

type QueuedFile = {
  /** kbFileKey(file) — React key, de-dup token, and result-attribution token. */
  key: string;
  file: File;
  status: QueueStatus;
  /** Client pre-validation reason OR the bot's per-file rejection reason. */
  error: string | null;
  documentId: string | null;
};

function fmtBytes(n: number | null | undefined): string {
  if (n == null) return "—";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function fmtDate(iso: string | null): string {
  return iso ? iso.slice(0, 10) : "—";
}

function KbStatusBadge({ status }: { status: KbDocument["status"] }) {
  const t = useTranslations("Knowledge");
  if (status === "completed") return <StatusBadge status="healthy" label={t("statusReady")} compact />;
  if (status === "failed") return <StatusBadge status="down" label={t("statusFailed")} compact />;
  if (status === "partial") return <StatusBadge status="degraded" label={t("statusPartial")} compact />;
  if (status === "processing") {
    return (
      <span
        className="inline-flex items-center gap-2 rounded-full text-[11.5px] font-medium uppercase tracking-wider text-sky-300"
        style={{ background: "rgba(96,165,250,0.10)", padding: "3px 10px" }}
      >
        <Icon name="loader" size={11} className="spin" />
        {t("statusProcessing")}
      </span>
    );
  }
  // "pending" (template, castanha) and "queued" (curupira) are the same lifecycle
  // state — accepted, not started — so they render identically.
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full text-[11.5px] font-medium uppercase tracking-wider text-[var(--fg-2)]"
      style={{ background: "rgba(255,255,255,0.04)", padding: "3px 10px" }}
    >
      <Icon name="clock" size={11} />
      {t("statusPending")}
    </span>
  );
}

function QueueStatusChip({ status }: { status: QueueStatus }) {
  const t = useTranslations("Knowledge");
  if (status === "accepted") return <StatusBadge status="healthy" label={t("queueAccepted")} compact />;
  if (status === "rejected") return <StatusBadge status="down" label={t("queueRejected")} compact />;
  if (status === "unknown") return <StatusBadge status="degraded" label={t("queueUnknown")} compact />;
  if (status === "uploading") {
    return (
      <span
        className="inline-flex items-center gap-2 rounded-full text-[11.5px] font-medium uppercase tracking-wider text-sky-300"
        style={{ background: "rgba(96,165,250,0.10)", padding: "3px 10px" }}
      >
        <Icon name="loader" size={11} className="spin" />
        {t("queueUploading")}
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full text-[11.5px] font-medium uppercase tracking-wider text-[var(--fg-2)]"
      style={{ background: "rgba(255,255,255,0.04)", padding: "3px 10px" }}
    >
      <Icon name="clock" size={11} />
      {t("queueQueued")}
    </span>
  );
}

export function KnowledgeBase({
  botId,
  initial,
  total,
}: {
  botId: string;
  initial: KbDocument[];
  total: number;
}) {
  const router = useRouter();
  const [uploading, startUpload] = useTransition();
  const [queue, setQueue] = useState<QueuedFile[]>([]);
  const [dragDepth, setDragDepth] = useState(0);
  const [pendingDelete, setPendingDelete] = useState<KbDocument | null>(null);
  const [deleting, startDelete] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);
  const t = useTranslations("Knowledge");
  const tErr = useTranslations("Errors");
  const common = useTranslations("Common");
  const f = useFormatter();

  // The documents list is server-rendered but also refreshed by the poll below, so it
  // needs local state.
  const [docs, setDocs] = useState<KbDocument[]>(initial);
  const [docTotal, setDocTotal] = useState(total);

  /**
   * Retire staged rows whose real document row has landed in the table below. Pruning the
   * queue itself, rather than filtering at render time, matters twice over: it releases the
   * retained File objects, and it keeps the KB_MAX_BATCH_FILES accounting honest — rows that
   * were merely hidden still counted, which silently exhausted the cap and dead-ended the tab
   * after 20 uploads.
   *
   * The `!r.documentId` arm covers a row the bot accepted without returning an id, which the
   * schema permits and which could otherwise never reconcile away.
   *
   * Called from the two places that set `docs` rather than from an effect keyed on `docs`:
   * setState inside an effect body is what triggers the cascading renders React warns about.
   */
  const reconcileQueue = useCallback((documents: KbDocument[]) => {
    const ids = new Set(documents.map((d) => d.id));
    setQueue((cur) => {
      const next = cur.filter(
        (r) => !(r.status === "accepted" && (!r.documentId || ids.has(r.documentId))),
      );
      return next.length === cur.length ? cur : next; // identity when unchanged
    });
  }, []);

  // Re-seed whenever a navigation or router.refresh() delivers fresh props. Adjusting
  // state during render is React's recommended alternative to a prop-sync effect — the
  // same pattern components/fleet/bot-form-modal.tsx uses to reset on reopen.
  const [seeded, setSeeded] = useState(initial);
  if (initial !== seeded) {
    setSeeded(initial);
    setDocs(initial);
    setDocTotal(total);
    reconcileQueue(initial);
  }

  const counts = docs.reduce<Record<string, number>>((a, d) => {
    a[d.status] = (a[d.status] ?? 0) + 1;
    return a;
  }, {});
  // "queued" (curupira) and "pending" (template/castanha) both mean not-yet-started.
  const queueDepth = (counts.queued ?? 0) + (counts.pending ?? 0) + (counts.processing ?? 0);
  const totalChunks = docs.reduce((s, d) => s + (d.chunk_count || 0), 0);
  const totalBytes = docs.reduce((s, d) => s + (d.file_size_bytes || 0), 0);

  // ── Polling ────────────────────────────────────────────────────────────────
  const refreshDocs = useCallback(async () => {
    try {
      const res = await fetch(`/api/bots/${botId}/kb`, { cache: "no-store" });
      if (!res.ok) return; // 401/404/503 — skip this tick, keep the last good list
      const data = (await res.json()) as { documents: KbDocument[]; total: number };
      setDocs(data.documents);
      setDocTotal(data.total);
      reconcileQueue(data.documents);
    } catch {
      // Transport blip: keep what we have and try again next tick.
    }
  }, [botId, reconcileQueue]);

  const ingesting = docs.some(
    (d) => d.status === "queued" || d.status === "pending" || d.status === "processing",
  );

  useEffect(() => {
    if (!ingesting) return;
    let ticks = 0;
    const id = setInterval(() => {
      // Hidden check BEFORE the counter: a backgrounded tab must not spend its budget on
      // ticks that make no request, or it would exhaust the cap having polled zero times.
      if (document.hidden) return;
      if (++ticks > KB_POLL_MAX_TICKS) {
        clearInterval(id);
        return;
      }
      void refreshDocs();
    }, KB_POLL_MS);

    // Returning to the tab re-arms the budget and refreshes at once, so a long spell in the
    // background can never leave the table frozen on stale "Processing" badges.
    const onVisible = () => {
      if (document.hidden) return;
      ticks = 0;
      void refreshDocs();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [ingesting, refreshDocs]);


  // Dropping a file anywhere OUTSIDE the dropzone makes the browser navigate to it,
  // which would destroy the staged queue. Swallow those drops globally.
  useEffect(() => {
    const block = (e: DragEvent) => e.preventDefault();
    window.addEventListener("dragover", block);
    window.addEventListener("drop", block);
    return () => {
      window.removeEventListener("dragover", block);
      window.removeEventListener("drop", block);
    };
  }, []);

  // ── Staging ────────────────────────────────────────────────────────────────
  const buildRow = (file: File): QueuedFile => {
    const base = { key: kbFileKey(file), file, documentId: null };
    if (!/\.pdf$/i.test(file.name)) {
      return { ...base, status: "rejected", error: tErr("pdfOnly") };
    }
    if (file.size === 0) return { ...base, status: "rejected", error: t("emptyFile") };
    if (file.size > KB_MAX_FILE_SIZE_BYTES) {
      return { ...base, status: "rejected", error: t("fileTooLarge", { max: MAX_FILE_MB }) };
    }
    return { ...base, status: "queued", error: null };
  };

  const addFiles = (picked: FileList | File[] | null) => {
    const incoming = picked ? Array.from(picked) : [];
    if (incoming.length === 0) return;

    const seen = new Set(queue.map((r) => r.key));
    const rows: QueuedFile[] = [];
    let duplicates = 0;
    for (const file of incoming) {
      const key = kbFileKey(file);
      if (seen.has(key)) {
        duplicates += 1;
        continue;
      }
      seen.add(key);
      rows.push(buildRow(file));
    }

    // The cap is about upload volume, so only rows that will actually be sent count toward
    // it. Finished rows (accepted / rejected / unknown) are history and must not squeeze out
    // new work — counting them is what used to dead-end the tab after 20 files.
    const room =
      KB_MAX_BATCH_FILES -
      queue.filter((r) => r.status === "queued" || r.status === "uploading").length;
    const admitted = rows.slice(0, Math.max(0, room));
    const skipped = rows.length - admitted.length;

    if (admitted.length > 0) setQueue((cur) => [...cur, ...admitted]);
    if (duplicates > 0) toast.info(t("duplicateSkipped", { count: duplicates }));
    if (skipped > 0) toast.error(t("tooManyFiles", { max: KB_MAX_BATCH_FILES, count: skipped }));
  };

  const removeRow = (key: string) => setQueue((cur) => cur.filter((r) => r.key !== key));
  const clearFinished = () =>
    setQueue((cur) => cur.filter((r) => r.status === "queued" || r.status === "uploading"));

  // ── Submit ─────────────────────────────────────────────────────────────────
  const pendingRows = queue.filter((r) => r.status === "queued");
  // Rows still in play. Distinct from pendingRows because a row flips to "uploading" the
  // moment its group is sent, which would otherwise collapse the footer count to zero
  // mid-submit ("Uploading 0 files…").
  const activeRows = queue.filter((r) => r.status === "queued" || r.status === "uploading");
  const activeBytes = activeRows.reduce((s, r) => s + r.file.size, 0);
  const groups = packKbUploadGroups(pendingRows, (r) => r.file.size);
  const tooManyGroups = groups.length > KB_MAX_UPLOAD_REQUESTS;

  const submit = () => {
    if (pendingRows.length === 0 || tooManyGroups) return;

    startUpload(async () => {
      let accepted = 0;
      let rejected = 0;

      for (const group of groups) {
        const keys = new Set(group.map((r) => r.key));
        setQueue((rows) =>
          rows.map((r) => (keys.has(r.key) ? { ...r, status: "uploading", error: null } : r)),
        );

        const form = new FormData();
        for (const row of group) {
          form.append("files", row.file, row.file.name);
          form.append("keys", row.key); // index-aligned with `files`
        }

        try {
          const res = await uploadKbBatchAction(botId, form);
          if (!res.ok) {
            // Branch on what the server says actually happened. Re-queueing everything
            // unconditionally would loop forever on a terminal failure, and would re-send a
            // group whose fate is unknown — duplicating documents on bots that don't dedup.
            const settled: QueueStatus =
              res.disposition === "retry"
                ? "queued"
                : res.disposition === "unknown"
                  ? "unknown"
                  : "rejected";
            setQueue((rows) =>
              rows.map((r) =>
                keys.has(r.key)
                  ? { ...r, status: settled, error: settled === "queued" ? null : res.error }
                  : r,
              ),
            );
            toast.error(res.error);
            break; // whatever the cause, the next group would meet it too
          }
          const byKey = new Map(res.outcomes.map((o) => [o.key, o]));
          // Count from the per-file outcomes, not the wire counters, so the summary toast can
          // never disagree with the rows on screen.
          for (const o of res.outcomes) {
            if (o.status === "accepted") accepted += 1;
            else if (o.status === "rejected") rejected += 1;
          }
          setQueue((rows) =>
            rows.map((r) => {
              const o = byKey.get(r.key);
              if (!o) return r;
              if (o.status === "accepted") {
                return { ...r, status: "accepted", error: null, documentId: o.documentId };
              }
              // "unsent" never reached the bot — safe to leave staged for the next attempt.
              if (o.status === "unsent") return { ...r, status: "queued", error: null };
              return { ...r, status: "rejected", error: o.error ?? t("uploadFailed") };
            }),
          );
          if (res.outcomes.some((o) => o.status === "unsent")) break;
        } catch (err) {
          // THROWN, not returned: the Server Action request itself failed — most likely Next
          // rejected the body against serverActions.bodySizeLimit, or the connection dropped
          // mid-upload. Without this catch the whole transition callback unwinds and these
          // rows stay stuck on "uploading" forever.
          //
          // Settled as "unknown" rather than re-queued: a dropped connection is indeterminate
          // from here, and silently re-sending is how duplicates get created.
          console.error("KB batch upload failed", err);
          setQueue((rows) =>
            rows.map((r) =>
              keys.has(r.key) ? { ...r, status: "unknown", error: t("uploadInterrupted") } : r,
            ),
          );
          toast.error(t("uploadInterrupted"));
          break;
        }
      }

      if (accepted > 0 && rejected === 0) toast.success(t("batchAcceptedToast", { count: accepted }));
      else if (accepted === 0 && rejected > 0) toast.error(t("batchAllRejectedToast", { count: rejected }));
      else if (accepted > 0 && rejected > 0) toast.warning(t("batchMixedToast", { accepted, rejected }));

      router.refresh();
    });
  };

  const reallyDelete = () => {
    if (!pendingDelete) return;
    const doc = pendingDelete;
    startDelete(async () => {
      const res = await deleteKbAction(botId, doc.id);
      if (res.ok) {
        toast.success(t("removedToast", { name: doc.original_filename }));
        setPendingDelete(null);
        router.refresh();
      } else {
        toast.error(res.error);
      }
    });
  };

  // `queue` is the single source of truth — accepted rows are pruned from it outright by the
  // reconciliation effect above, so there is nothing left to filter at render time.
  const hasFinished = queue.some((r) => r.status !== "queued" && r.status !== "uploading");
  const dragging = dragDepth > 0;

  return (
    <div className="mx-auto max-w-[1400px] px-4 pb-24 pt-6 md:px-6 md:pb-6">
      {/* Phones: compact 3-up stats. */}
      <div className="mb-4 grid grid-cols-3 gap-2 md:hidden">
        <MiniStat label={t("miniTotal")} value={f.number(docTotal)} sub={t("miniTotalSub")} />
        <MiniStat label={t("miniReady")} value={f.number(counts.completed ?? 0)} sub={t("miniReadySub")} />
        <MiniStat label={t("miniQueue")} value={f.number(queueDepth)} sub={t("miniQueueSub")} />
      </div>
      {/* Desktop: KPI cards. */}
      <div className="mb-5 hidden grid-cols-2 gap-3 md:grid lg:grid-cols-3">
        <KPI
          label={t("kpiDocuments")}
          value={f.number(docTotal)}
          sublabel={t("kpiDocsSub", {
            completed: counts.completed ?? 0,
            processing: queueDepth,
            failed: counts.failed ?? 0,
          })}
          icon="fileText"
        />
        <KPI label={t("kpiTotalChunks")} value={f.number(totalChunks)} sublabel={t("kpiChunksSub")} icon="cpu" />
        <KPI label={t("kpiStorage")} value={fmtBytes(totalBytes)} sublabel={t("kpiStorageSub")} icon="database" />
      </div>

      {/* Dropzone */}
      <input
        ref={fileRef}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        className="hidden"
        onChange={(e) => {
          addFiles(e.target.files);
          e.target.value = ""; // so re-picking the same file fires `change` again
        }}
      />
      <button
        type="button"
        onClick={() => fileRef.current?.click()}
        onDragEnter={(e) => {
          e.preventDefault();
          // Depth counting, not a boolean: dragleave fires every time the pointer
          // crosses a CHILD element's boundary, so a naive flag flickers off over the
          // inner text.
          setDragDepth((d) => d + 1);
        }}
        onDragOver={(e) => {
          // preventDefault() is what makes the drop event fire at all — an uncancelled
          // dragover resets the drag operation to "none" and the browser rejects the drop.
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy"; // cursor feedback only
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          setDragDepth((d) => Math.max(0, d - 1));
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragDepth(0);
          addFiles(e.dataTransfer.files);
        }}
        className="card card-interactive w-full cursor-pointer text-left"
        style={{
          borderStyle: "dashed",
          ...(dragging
            ? { borderColor: "rgba(91,140,255,0.55)", background: "rgba(91,140,255,0.06)" }
            : null),
        }}
      >
        <div className="flex items-center justify-between gap-4 p-4 md:gap-5 md:p-5">
          <div className="flex items-center gap-3 md:gap-4">
            <div
              className="rounded-xl p-3"
              style={{ background: "rgba(91,140,255,0.10)", border: "1px solid rgba(91,140,255,0.25)" }}
            >
              <Icon name="upload" size={18} className="text-[#a8c0ff]" />
            </div>
            <div>
              <div className="text-[14px] font-semibold tracking-tight">{t("uploadTitle")}</div>
              <div className="mt-0.5 text-[12.5px] text-[var(--fg-2)]">
                {dragging ? t("dropHere") : t("uploadHint")}
              </div>
              <div className="mt-0.5 text-[11.5px] text-[var(--fg-3)]">
                {t("uploadLimits", { maxMb: MAX_FILE_MB, maxFiles: KB_MAX_BATCH_FILES })}
              </div>
            </div>
          </div>
          <span className="btn btn-primary shrink-0">
            <Icon name="plus" size={14} /> {t("selectFiles")}
          </span>
        </div>
      </button>

      {/* Staged queue */}
      {queue.length > 0 && (
        <div className="card mt-4 overflow-hidden">
          <div className="hairline-b flex items-center justify-between gap-3 px-5 py-3">
            <div className="flex items-center gap-3">
              <h3 className="text-[13.5px] font-semibold tracking-tight">{t("stagedTitle")}</h3>
              <span className="font-mono text-[11.5px] text-[var(--fg-3)]">
                {f.number(queue.length)}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {hasFinished && (
                <Button variant="ghost" size="xs" onClick={clearFinished} disabled={uploading}>
                  {t("clearFinished")}
                </Button>
              )}
              <Button variant="ghost" size="xs" onClick={() => setQueue([])} disabled={uploading}>
                {t("clearAll")}
              </Button>
            </div>
          </div>

          {/* Capped so the Upload action never scrolls out of reach at 20 rows. */}
          <div className="scroll max-h-[380px] overflow-y-auto">
            {queue.map((row) => (
              <div key={row.key} className="hairline-b flex items-start gap-2.5 px-4 py-2.5 last:border-b-0">
                <div
                  className="shrink-0 rounded-md p-2"
                  style={{ background: "rgba(239,107,107,0.10)", color: "#fca5a5" }}
                >
                  <Icon name="pdf" size={16} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12.5px] font-semibold leading-snug">{row.file.name}</div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                    <QueueStatusChip status={row.status} />
                    <span className="font-mono text-[10.5px] text-[var(--fg-3)]">
                      {fmtBytes(row.file.size)}
                    </span>
                  </div>
                  {row.error && (
                    <div className="mt-1 break-words font-mono text-[11px] leading-snug text-rose-300/90">
                      <Icon name="alert" size={11} className="mr-1 inline -translate-y-px" />
                      {row.error}
                    </div>
                  )}
                </div>
                <IconButton
                  icon="x"
                  title={t("removeFromQueue")}
                  size={28}
                  disabled={uploading}
                  onClick={() => removeRow(row.key)}
                />
              </div>
            ))}
          </div>

          {tooManyGroups && (
            <div
              className="mx-4 mt-3 flex items-start gap-2 rounded-lg px-3 py-2 text-[12px] leading-snug"
              style={{
                background: "rgba(239,107,107,0.08)",
                border: "1px solid rgba(239,107,107,0.25)",
                color: "#fca5a5",
              }}
            >
              <Icon name="alertCircle" size={14} className="mt-px shrink-0" />
              <span>
                {t("selectionTooLarge", {
                  maxMb: Math.round(KB_MAX_SELECTION_BYTES / (1024 * 1024)),
                })}
              </span>
            </div>
          )}

          {/* Only while something is still uploadable — a queue of purely rejected rows
              needs the Clear buttons, not a disabled "Upload 0 files". */}
          {activeRows.length > 0 && (
            <div className="hairline-t flex flex-wrap items-center justify-between gap-3 bg-[var(--bg-2)]/30 px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-[var(--fg-3)]">
                <span className="font-mono">
                  {t("stagedReady", { count: activeRows.length, size: fmtBytes(activeBytes) })}
                </span>
                {groups.length > 1 && !tooManyGroups && (
                  <span className="font-mono">· {t("splitNote", { count: groups.length })}</span>
                )}
              </div>
              <Button
                variant="primary"
                icon="upload"
                onClick={submit}
                loading={uploading}
                disabled={pendingRows.length === 0 || tooManyGroups}
              >
                {uploading
                  ? t("uploadingN", { count: activeRows.length })
                  : t("uploadN", { count: activeRows.length })}
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Documents table */}
      <div className="card mt-5 overflow-hidden">
        <div className="hairline-b flex items-center justify-between gap-3 px-5 py-3">
          <div className="flex items-center gap-3">
            <h3 className="text-[13.5px] font-semibold tracking-tight">{t("documents")}</h3>
            <span className="font-mono text-[11.5px] text-[var(--fg-3)]">{f.number(docTotal)}</span>
          </div>
          {/* Always-available recovery: the poll stops after KB_POLL_MAX_TICKS and skips
              ticks on a 401, so there must be a way to refresh that doesn't need a reload. */}
          <Button variant="ghost" size="xs" icon="refresh" onClick={() => void refreshDocs()}>
            {common("refresh")}
          </Button>
        </div>
        {/* Phones: document cards (the table overflows on small screens). */}
        <div className="md:hidden">
          {docs.length === 0 && (
            <div className="px-4 py-10 text-center text-[12.5px] text-[var(--fg-3)]">
              {t("emptyDocs")}
            </div>
          )}
          {docs.map((doc) => (
            <div key={doc.id} className="hairline-b flex items-start gap-2.5 px-4 py-3 last:border-b-0">
              <div
                className="shrink-0 rounded-md p-2"
                style={{ background: "rgba(239,107,107,0.10)", color: "#fca5a5" }}
              >
                <Icon name="pdf" size={16} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="break-words text-[12.5px] font-semibold leading-snug">
                  {doc.original_filename}
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                  <KbStatusBadge status={doc.status} />
                  {(doc.status === "completed" || doc.status === "partial") && (
                    <span className="font-mono text-[10.5px] text-[var(--fg-3)]">
                      {t("chunksCount", { count: doc.chunk_count })}
                    </span>
                  )}
                  <span className="font-mono text-[10.5px] text-[var(--fg-3)]">
                    {fmtBytes(doc.file_size_bytes)}
                  </span>
                  <span className="font-mono text-[10.5px] text-[var(--fg-3)]">{fmtDate(doc.upload_date)}</span>
                </div>
                {doc.error_message && (
                  <div className="mt-1 font-mono text-[11px] leading-snug text-rose-300/90">
                    <Icon name="alert" size={11} className="mr-1 inline -translate-y-px" />
                    {doc.error_message}
                  </div>
                )}
              </div>
              <IconButton icon="trash" title={t("delete")} size={28} onClick={() => setPendingDelete(doc)} />
            </div>
          ))}
        </div>

        {/* Desktop: full table. */}
        <div className="scroll hidden overflow-x-auto md:block">
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="bg-[var(--bg-2)]/30 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--fg-3)]">
                <th className="px-4 py-2 text-left">{t("colFile")}</th>
                <th className="px-3 py-2 text-right">{t("colChunks")}</th>
                <th className="px-3 py-2 text-left">{t("colStatus")}</th>
                <th className="px-3 py-2 text-left">{t("colUploaded")}</th>
                <th className="px-3 py-2 text-right">{t("colSize")}</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {docs.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-[12.5px] text-[var(--fg-3)]">
                    {t("emptyDocs")}
                  </td>
                </tr>
              )}
              {docs.map((doc) => (
                <tr key={doc.id} className="transition-colors hover:bg-[var(--bg-2)]/50">
                  <td className="px-4 py-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="shrink-0 rounded-md p-2" style={{ background: "rgba(239,107,107,0.10)", color: "#fca5a5" }}>
                        <Icon name="pdf" size={16} />
                      </div>
                      <div className="min-w-0">
                        <div className="max-w-[440px] truncate text-[13px] font-semibold">{doc.original_filename}</div>
                        <div className="mt-0.5 font-mono text-[11px] text-[var(--fg-3)]">{doc.id}</div>
                        {doc.error_message && (
                          <div className="mt-1 max-w-[520px] font-mono text-[11.5px] leading-snug text-rose-300/90">
                            <Icon name="alert" size={11} className="mr-1 inline -translate-y-px" />
                            {doc.error_message}
                          </div>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums text-[var(--fg-1)]">
                    {doc.status === "completed" || doc.status === "partial" ? (
                      f.number(doc.chunk_count)
                    ) : (
                      <span className="text-[var(--fg-3)]">—</span>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    <KbStatusBadge status={doc.status} />
                  </td>
                  <td className="px-3 py-3 font-mono text-[12px] text-[var(--fg-2)]">{fmtDate(doc.upload_date)}</td>
                  <td className="px-3 py-3 text-right font-mono text-[12px] text-[var(--fg-2)]">
                    {fmtBytes(doc.file_size_bytes)}
                  </td>
                  <td className="px-3 py-3 text-right">
                    <IconButton icon="trash" title={t("delete")} size={28} onClick={() => setPendingDelete(doc)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        open={!!pendingDelete}
        onClose={() => setPendingDelete(null)}
        title={t("removeTitle")}
        footer={
          <>
            <Button variant="ghost" onClick={() => setPendingDelete(null)} disabled={deleting}>
              {common("cancel")}
            </Button>
            <Button variant="danger" icon="trash" onClick={reallyDelete} loading={deleting}>
              {deleting ? common("removing") : t("removeDoc")}
            </Button>
          </>
        }
      >
        <div className="text-[13px] leading-relaxed text-[var(--fg-1)]">
          {t.rich("removeConfirm", {
            name: pendingDelete?.original_filename ?? "",
            strong: (chunks) => <strong className="text-[var(--fg-0)]">{chunks}</strong>,
          })}
        </div>
      </Modal>
    </div>
  );
}
