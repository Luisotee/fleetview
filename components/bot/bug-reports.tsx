"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import { ChatBubble } from "@/components/bot/chat-bubble";
import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { Modal } from "@/components/modal";
import { Badge, EmptyState, type Tone } from "@/components/primitives";
import {
  deleteBugReportAction,
  getBugReportAction,
  listBugReportsAction,
  updateBugReportAction,
} from "@/lib/actions/bug-reports";
import { BroadcastPlatformSchema, BUG_REPORT_NOTE_MAX } from "@/lib/bot-api/schemas";
import type {
  BugReportDetail,
  BugReportSource,
  BugReportStatus,
  BugReportSummary,
  BugReportsResponse,
} from "@/lib/bot-api";
import { cn, isKnown, parseBotDate } from "@/lib/utils";

/** The bot's max `limit` on GET /admin/bug-reports. */
const MAX_LIMIT = 200;

const STATUSES: BugReportStatus[] = ["open", "resolved", "ignored"];
const SOURCES: BugReportSource[] = ["user", "agent", "model_error", "job_crash", "pdf_failure"];

const STATUS_TONE: Record<BugReportStatus, Tone> = {
  open: "warn",
  resolved: "ok",
  ignored: "neutral",
};

const SOURCE_TONE: Record<BugReportSource, Tone> = {
  user: "info",
  agent: "accent",
  model_error: "bad",
  job_crash: "bad",
  pdf_failure: "warn",
};

/** Categories the bot documents; anything else is shown raw so a new one can't break the page. */
const KNOWN_CATEGORIES = ["user_request", "wrong_answer", "user_complaint", "tool_failure", "other"] as const;
const KNOWN_CONVERSATION_TYPES = ["private", "group"] as const;

/** The reference the bot gives the user ("#1a2b3c4d"): the first 8 hex chars of the id. */
function shortRef(id: string): string {
  return id.replace(/-/g, "").slice(0, 8);
}

type Counts = BugReportsResponse["counts_by_status"];

/** Append a later page, skipping anything already listed. */
function appendNew(items: BugReportSummary[], page: BugReportSummary[]): BugReportSummary[] {
  const ids = new Set(items.map((r) => r.id));
  return [...items, ...page.filter((r) => !ids.has(r.id))];
}

const seenAt = (r: BugReportSummary) => parseBotDate(r.last_seen_at).getTime();

/**
 * Put a report back into the loaded list in the bot's order (last seen, newest first).
 * Returns null when it sorts after the last loaded row while more pages exist: it
 * belongs to a page that isn't loaded, and "Load more" will bring it.
 */
function insertSorted(items: BugReportSummary[], r: BugReportSummary, hasMore: boolean): BugReportSummary[] | null {
  const at = items.findIndex((x) => seenAt(x) < seenAt(r));
  if (at === -1) return hasMore ? null : [...items, r];
  return [...items.slice(0, at), r, ...items.slice(at)];
}

/** One list request: a snapshot from offset 0 (replaces the list) or a later page (appends). */
type ListRequest = {
  status: BugReportStatus | null;
  source: BugReportSource | null;
  limit: number;
  offset: number;
};

export function BugReports({
  botId,
  botName,
  botColor,
  initial,
  initialStatus,
  pageSize,
}: {
  botId: string;
  botName: string;
  botColor: string;
  initial: BugReportsResponse;
  initialStatus: BugReportStatus | null;
  pageSize: number;
}) {
  const t = useTranslations("BugReports");
  const common = useTranslations("Common");
  const tErr = useTranslations("Errors");
  const f = useFormatter();

  const [status, setStatus] = useState<BugReportStatus | null>(initialStatus);
  const [source, setSource] = useState<BugReportSource | null>(null);
  const [items, setItems] = useState<BugReportSummary[]>(initial.reports);
  const [total, setTotal] = useState(initial.total);
  const [counts, setCounts] = useState<Counts>(initial.counts_by_status);
  const [error, setError] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [loading, startLoad] = useTransition();
  const [loadingMore, startLoadMore] = useTransition();
  // Only the latest request may write: a slow response for the previous filter must
  // not render under the current one, nor undo a triage made while it was in flight.
  const reqSeq = useRef(0);
  const pending = useRef<ListRequest | null>(null);
  // Mutation callbacks run after an await, so they read the list through refs rather
  // than the (possibly stale) render they were created in.
  const itemsRef = useRef(items);
  const totalRef = useRef(total);
  const statusRef = useRef(status);
  useEffect(() => {
    itemsRef.current = items;
    totalRef.current = total;
    statusRef.current = status;
  }, [items, total, status]);

  const fmtDate = (iso: string | null) =>
    iso ? f.dateTime(parseBotDate(iso), { dateStyle: "medium", timeStyle: "short" }) : "—";
  const fmtAgo = (iso: string) => f.relativeTime(parseBotDate(iso));

  const load = useCallback(
    (req: ListRequest, more = false) => {
      const seq = ++reqSeq.current;
      pending.current = req;
      (more ? startLoadMore : startLoad)(async () => {
        try {
          const res = await listBugReportsAction(botId, req);
          if (seq !== reqSeq.current) return;
          pending.current = null;
          if (!res.ok) {
            if (more) toast.error(res.error);
            else setError(res.error);
            return;
          }
          setItems((cur) => (req.offset === 0 ? res.data.reports : appendNew(cur, res.data.reports)));
          setTotal(res.data.total);
          setCounts(res.data.counts_by_status);
          setError(null);
        } catch {
          if (seq !== reqSeq.current) return;
          pending.current = null;
          toast.error(tErr("actionFailed"));
        }
      });
    },
    [botId, tErr],
  );

  /** Re-read the first `rows` rows in one query (capped at the bot's max limit). */
  const snapshot = (st: BugReportStatus | null, src: BugReportSource | null, rows: number, more = false) =>
    load({ status: st, source: src, limit: Math.min(Math.max(rows, pageSize), MAX_LIMIT), offset: 0 }, more);

  const pickStatus = (s: BugReportStatus | null) => {
    setStatus(s);
    snapshot(s, source, pageSize);
  };
  const pickSource = (s: BugReportSource | null) => {
    setSource(s);
    snapshot(status, s, pageSize);
  };
  const refresh = () => snapshot(status, source, items.length);

  /**
   * The API pages by offset over a list ordered by last_seen_at, which shifts whenever a
   * report recurs or leaves the filter elsewhere, so offset pages can skip rows. Re-read
   * everything loaded so far plus a page as one consistent query instead; only past the
   * bot's max limit fall back to offset paging (and its skip risk — there's no cursor).
   */
  const loadMore = () => {
    const rows = items.length + pageSize;
    if (rows <= MAX_LIMIT) snapshot(status, source, rows, true);
    else load({ status, source, limit: pageSize, offset: items.length }, true);
  };

  /**
   * A mutation landed: a list request still in flight was read before it and would
   * overwrite it. Drop that response; if it was a filter change / refresh, re-issue it
   * so the chosen filter still gets data (a dropped "Load more" can just be clicked again).
   */
  const supersedeInFlight = () => {
    const req = pending.current;
    reqSeq.current += 1;
    pending.current = null;
    if (req && req.offset === 0) load(req);
  };

  /** A triage changed one report: patch the counts and its row from the pre-change status. */
  const onUpdated = (prevStatus: BugReportStatus, next: BugReportDetail) => {
    supersedeInFlight();
    if (prevStatus !== next.status) {
      setCounts((c) => ({ ...c, [prevStatus]: c[prevStatus] - 1, [next.status]: c[next.status] + 1 }));
    }
    const cur = itemsRef.current;
    const inList = cur.some((r) => r.id === next.id);
    const matches = !statusRef.current || next.status === statusRef.current;
    if (inList && !matches) {
      setItems(cur.filter((r) => r.id !== next.id));
      setTotal((n) => n - 1);
    } else if (inList) {
      setItems(cur.map((r) => (r.id === next.id ? next : r)));
    } else if (matches) {
      // Left the filter and came back (e.g. reopened, then resolved again).
      const inserted = insertSorted(cur, next, cur.length < totalRef.current);
      if (inserted) setItems(inserted);
      setTotal((n) => n + 1);
    }
  };

  const onDeleted = (id: string, prevStatus: BugReportStatus) => {
    supersedeInFlight();
    setCounts((c) => ({ ...c, [prevStatus]: c[prevStatus] - 1 }));
    if (itemsRef.current.some((r) => r.id === id)) {
      setItems(itemsRef.current.filter((r) => r.id !== id));
      setTotal((n) => n - 1);
    }
    setDetailId(null);
  };

  const allCount = counts.open + counts.resolved + counts.ignored;

  return (
    <div className="mx-auto max-w-[1400px] px-4 pb-24 pt-6 md:px-6 md:pb-6">
      <div className="card overflow-hidden">
        <div className="hairline-b flex flex-wrap items-center justify-between gap-3 px-4 py-3 md:px-5">
          <div className="flex flex-wrap items-center gap-1.5">
            {[...STATUSES, null].map((s) => (
              <FilterPill
                key={s ?? "all"}
                active={status === s}
                disabled={loading}
                onClick={() => pickStatus(s)}
                label={s ? t(`status.${s}`) : t("filterAll")}
                count={s ? counts[s] : allCount}
              />
            ))}
          </div>
          <div className="flex items-center gap-2">
            {loading && <Icon name="loader" size={14} className="spin text-[var(--fg-3)]" />}
            <Button
              variant="ghost"
              size="xs"
              icon="refresh"
              disabled={loading}
              onClick={refresh}
            >
              {common("refresh")}
            </Button>
          </div>
        </div>
        <div className="hairline-b flex flex-wrap items-center gap-1.5 px-4 py-2.5 md:px-5">
          <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-3)]">
            {t("sourceLabel")}
          </span>
          {[null, ...SOURCES].map((s) => (
            <FilterPill
              key={s ?? "all"}
              active={source === s}
              disabled={loading}
              onClick={() => pickSource(s)}
              label={s ? t(`source.${s}`) : t("filterAll")}
            />
          ))}
        </div>

        {error ? (
          <div className="px-5 py-6 font-mono text-[12px] text-rose-300">{error}</div>
        ) : items.length === 0 ? (
          <EmptyState
            icon="bug"
            title={status === "open" && !source ? t("emptyOpenTitle") : t("emptyTitle")}
            hint={status === "open" && !source ? t("emptyOpenHint") : t("emptyHint")}
          />
        ) : (
          <div className="divide-y divide-[var(--line)]">
            {items.map((r) => (
              <ReportRow key={r.id} r={r} fmtAgo={fmtAgo} onOpen={() => setDetailId(r.id)} />
            ))}
          </div>
        )}

        {!error && items.length < total && (
          <div className="hairline-t flex justify-center px-4 py-3">
            <Button
              variant="ghost"
              size="sm"
              loading={loadingMore}
              disabled={loading}
              onClick={loadMore}
            >
              {t("loadMore")}
            </Button>
          </div>
        )}
      </div>

      {detailId && (
        <DetailModal
          key={detailId}
          botId={botId}
          botName={botName}
          botColor={botColor}
          reportId={detailId}
          fmtDate={fmtDate}
          onClose={() => setDetailId(null)}
          onUpdated={onUpdated}
          onDeleted={onDeleted}
        />
      )}
    </div>
  );
}

function FilterPill({
  active,
  disabled,
  onClick,
  label,
  count,
}: {
  active: boolean;
  disabled: boolean;
  onClick: () => void;
  label: string;
  count?: number;
}) {
  const f = useFormatter();
  return (
    <button
      type="button"
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "rounded-md border px-2.5 py-1 text-[12px] transition-colors",
        active
          ? "border-[rgba(91,140,255,0.30)] bg-[rgba(91,140,255,0.12)] text-[#a8c0ff]"
          : "border-[var(--line)] text-[var(--fg-2)] hover:text-[var(--fg-0)]",
      )}
    >
      {label}
      {count !== undefined && <span className="ml-1.5 font-mono text-[var(--fg-3)]">{f.number(count)}</span>}
    </button>
  );
}

function useLabels() {
  const t = useTranslations("BugReports");
  const tb = useTranslations("Broadcasts");
  return {
    category: (c: string) => (isKnown(KNOWN_CATEGORIES, c) ? t(`category.${c}`) : c),
    platform: (p: string) => (isKnown(BroadcastPlatformSchema.options, p) ? tb(`platform.${p}`) : p),
    conversationType: (c: string) => (isKnown(KNOWN_CONVERSATION_TYPES, c) ? t(`conversationType.${c}`) : c),
  };
}

function ReportRow({
  r,
  fmtAgo,
  onOpen,
}: {
  r: BugReportSummary;
  fmtAgo: (iso: string) => string;
  onOpen: () => void;
}) {
  const t = useTranslations("BugReports");
  const labels = useLabels();
  const reporter = r.user_name ?? r.whatsapp_jid;
  const meta = [
    reporter,
    r.category && labels.category(r.category),
    r.client_id && labels.platform(r.client_id),
    r.error_type,
  ].filter(Boolean);

  return (
    <button
      type="button"
      onClick={onOpen}
      className="block w-full px-4 py-3.5 text-left transition-colors hover:bg-[rgba(255,255,255,0.02)] md:px-5"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={STATUS_TONE[r.status]}>{t(`status.${r.status}`)}</Badge>
        <Badge tone={SOURCE_TONE[r.source]}>{t(`source.${r.source}`)}</Badge>
        {r.occurrences > 1 && (
          <span className="font-mono text-[11.5px] text-[#fcd34d]">{t("occurrences", { count: r.occurrences })}</span>
        )}
        <span className="ml-auto font-mono text-[11px] text-[var(--fg-3)]">
          {t("lastSeen", { ago: fmtAgo(r.last_seen_at) })}
        </span>
      </div>
      <div className="mt-1.5 line-clamp-2 break-words text-[13px] font-medium leading-snug text-[var(--fg-0)]">
        {r.title}
      </div>
      {meta.length > 0 && (
        <div className="mt-1 truncate text-[11.5px] text-[var(--fg-3)]">{meta.join(" · ")}</div>
      )}
    </button>
  );
}

function DetailModal({
  botId,
  botName,
  botColor,
  reportId,
  fmtDate,
  onClose,
  onUpdated,
  onDeleted,
}: {
  botId: string;
  botName: string;
  botColor: string;
  reportId: string;
  fmtDate: (iso: string | null) => string;
  onClose: () => void;
  onUpdated: (prevStatus: BugReportStatus, next: BugReportDetail) => void;
  onDeleted: (id: string, prevStatus: BugReportStatus) => void;
}) {
  const t = useTranslations("BugReports");
  const common = useTranslations("Common");
  const tErr = useTranslations("Errors");
  const labels = useLabels();
  const [report, setReport] = useState<BugReportDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [note, setNote] = useState("");
  // The footer swaps to one of these inline confirms instead of a second dialog.
  const [confirm, setConfirm] = useState<"delete" | "discard" | null>(null);
  const [showTrace, setShowTrace] = useState(false);
  const [busy, startBusy] = useTransition();

  useEffect(() => {
    let live = true;
    getBugReportAction(botId, reportId)
      .then((res) => {
        if (!live) return;
        if (res.ok) {
          setReport(res.report);
          setNote(res.report.resolution_note ?? "");
        } else {
          setLoadError(res.error);
        }
      })
      .catch(() => live && setLoadError(tErr("actionFailed")));
    return () => {
      live = false;
    };
  }, [botId, reportId, tErr]);

  const triage = (next: BugReportStatus) => {
    if (!report) return;
    const trimmed = note.trim();
    const saved = report.resolution_note ?? "";
    // Omitted = leave the note alone; null = clear it.
    const resolutionNote = trimmed === saved ? undefined : trimmed || null;
    startBusy(async () => {
      try {
        const res = await updateBugReportAction(botId, report.id, { status: next, resolutionNote });
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        setReport(res.report);
        setNote(res.report.resolution_note ?? "");
        onUpdated(report.status, res.report);
        toast.success(t(`updatedToast.${next}`));
      } catch {
        toast.error(tErr("actionFailed"));
      }
    });
  };

  const remove = () => {
    if (!report) return;
    startBusy(async () => {
      try {
        const res = await deleteBugReportAction(botId, report.id);
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        toast.success(t("deletedToast"));
        onDeleted(report.id, report.status);
      } catch {
        toast.error(tErr("actionFailed"));
      }
    });
  };

  const noteDirty = !!report && note.trim() !== (report.resolution_note ?? "");

  /** Closing would silently drop a typed note, so ask first. */
  const requestClose = () => {
    if (busy) return;
    if (noteDirty) setConfirm("discard");
    else onClose();
  };

  const footer = !report ? undefined : confirm === "delete" ? (
    <>
      <span className="mr-auto text-[12.5px] text-[var(--fg-1)]">{t("confirmDelete")}</span>
      <Button variant="ghost" onClick={() => setConfirm(null)} disabled={busy}>
        {common("cancel")}
      </Button>
      <Button variant="danger" icon="trash" onClick={remove} loading={busy}>
        {t("delete")}
      </Button>
    </>
  ) : confirm === "discard" ? (
    <>
      <span className="mr-auto text-[12.5px] text-[var(--fg-1)]">{t("discardNote")}</span>
      <Button variant="ghost" onClick={() => setConfirm(null)}>
        {t("keepEditing")}
      </Button>
      <Button variant="danger" onClick={onClose}>
        {t("discard")}
      </Button>
    </>
  ) : (
    <>
      <Button variant="ghost" icon="trash" className="mr-auto" onClick={() => setConfirm("delete")} disabled={busy}>
        {t("delete")}
      </Button>
      {noteDirty && (
        <Button variant="secondary" icon="save" onClick={() => triage(report.status)} disabled={busy}>
          {t("saveNote")}
        </Button>
      )}
      {report.status === "open" ? (
        <>
          <Button variant="secondary" icon="eye" onClick={() => triage("ignored")} disabled={busy}>
            {t("ignore")}
          </Button>
          <Button variant="primary" icon="check" onClick={() => triage("resolved")} loading={busy}>
            {t("resolve")}
          </Button>
        </>
      ) : (
        <Button variant="primary" icon="refresh" onClick={() => triage("open")} loading={busy}>
          {t("reopen")}
        </Button>
      )}
    </>
  );

  return (
    <Modal open onClose={requestClose} title={report?.title ?? t("detailTitle")} width={760} footer={footer}>
      {loadError ? (
        <div className="font-mono text-[12px] text-rose-300">{loadError}</div>
      ) : !report ? (
        <div className="flex justify-center py-10">
          <Icon name="loader" size={18} className="spin text-[var(--fg-3)]" />
        </div>
      ) : (
        // The shared Modal doesn't cap its height; a report with context + traceback
        // would run off a laptop screen, so the body scrolls on its own.
        <div className="scroll -m-5 max-h-[calc(100dvh-9rem)] space-y-5 overflow-y-auto p-5 text-[13px]">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={STATUS_TONE[report.status]}>{t(`status.${report.status}`)}</Badge>
            <Badge tone={SOURCE_TONE[report.source]}>{t(`source.${report.source}`)}</Badge>
            {report.category && <Badge>{labels.category(report.category)}</Badge>}
            {report.occurrences > 1 && (
              <span className="font-mono text-[11.5px] text-[#fcd34d]">
                {t("occurrences", { count: report.occurrences })}
              </span>
            )}
            <span className="ml-auto font-mono text-[11.5px] text-[var(--fg-3)]" title={report.id}>
              #{shortRef(report.id)}
            </span>
          </div>

          {report.description && (
            <p className="whitespace-pre-wrap break-words leading-relaxed text-[var(--fg-1)]">{report.description}</p>
          )}

          <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-[12.5px] sm:grid-cols-2">
            <Field label={t("fieldReporter")} value={report.user_name} mono={report.whatsapp_jid} />
            <Field
              label={t("fieldChat")}
              value={[
                report.client_id && labels.platform(report.client_id),
                report.conversation_type && labels.conversationType(report.conversation_type),
              ]
                .filter(Boolean)
                .join(" · ")}
            />
            <Field label={t("fieldErrorType")} mono={report.error_type} />
            <Field label={t("fieldModels")} mono={report.models} />
            <Field label={t("fieldJob")} mono={report.job_id} />
            <Field label={t("fieldDocument")} mono={report.document_id} />
            <Field label={t("fieldFirstSeen")} value={fmtDate(report.created_at)} />
            <Field label={t("fieldLastSeen")} value={fmtDate(report.last_seen_at)} />
            {report.resolved_at && <Field label={t("fieldResolvedAt")} value={fmtDate(report.resolved_at)} />}
          </dl>

          <section>
            <SectionTitle>{t("contextTitle")}</SectionTitle>
            {report.context === null ? (
              <p className="text-[12.5px] text-[var(--fg-3)]">{t("contextCleared")}</p>
            ) : report.context.length === 0 ? (
              <p className="text-[12.5px] text-[var(--fg-3)]">{t("contextEmpty")}</p>
            ) : (
              <div className="space-y-3 rounded-lg border border-[var(--line)] bg-[var(--bg-2)]/30 p-3">
                {report.context.map((m, i) => (
                  <ChatBubble
                    key={`${m.at}-${i}`}
                    role={m.role}
                    content={m.content}
                    senderName={m.sender}
                    timestamp={m.at}
                    botName={botName}
                    botColor={botColor}
                    isGroup={report.conversation_type === "group"}
                  />
                ))}
              </div>
            )}
          </section>

          {report.error_detail && (
            <section>
              <button
                type="button"
                onClick={() => setShowTrace((v) => !v)}
                aria-expanded={showTrace}
                className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-3)] hover:text-[var(--fg-1)]"
              >
                <Icon name={showTrace ? "chevronDown" : "chevronRight"} size={12} />
                {t("tracebackTitle")}
              </button>
              {showTrace && (
                <pre className="scroll mt-2 max-h-[320px] overflow-auto rounded-lg border border-[var(--line)] bg-[var(--bg-2)]/40 p-3 font-mono text-[11.5px] leading-relaxed text-[var(--fg-1)]">
                  {report.error_detail}
                </pre>
              )}
            </section>
          )}

          <section>
            <SectionTitle>{t("noteTitle")}</SectionTitle>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={BUG_REPORT_NOTE_MAX}
              disabled={busy}
              placeholder={t("notePlaceholder")}
              className="input min-h-[72px] w-full resize-y py-2 leading-relaxed"
            />
          </section>
        </div>
      )}
    </Modal>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-3)]">{children}</div>;
}

function Field({ label, value, mono }: { label: string; value?: string | null; mono?: string | null }) {
  if (!value && !mono) return null;
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-[var(--fg-3)]">{label}</dt>
      <dd className="min-w-0 break-words text-[var(--fg-1)]">
        {value}
        {mono && <span className={cn("break-all font-mono text-[11.5px]", value && "ml-1.5 text-[var(--fg-3)]")}>{mono}</span>}
      </dd>
    </div>
  );
}
