"use client";

import { useFormatter, useNow, useTranslations } from "next-intl";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { Modal } from "@/components/modal";
import { Badge, EmptyState, type Tone } from "@/components/primitives";
import {
  controlBroadcastAction,
  createBroadcastAction,
  getBroadcastAction,
  listBroadcastsAction,
  listRecipientsAction,
  previewBroadcastAction,
  type BroadcastResult,
} from "@/lib/actions/broadcasts";
import type {
  Broadcast,
  BroadcastAudience,
  BroadcastControl,
  BroadcastPlatform,
  BroadcastPlatformsResponse,
  BroadcastPreviewResponse,
  BroadcastRecipient,
  BroadcastRecipientStatus,
  BroadcastStatus,
} from "@/lib/bot-api";
import { KNOWN_WAIT_REASONS, laneEtas, sameDay } from "@/lib/broadcast-eta";
import { cn, isKnown, newUuid, parseBotDate } from "@/lib/utils";

/** Mirrors the bot's BroadcastCreateRequest.text max_length. */
const MAX_TEXT = 3500;
/** The bot's GET /admin/broadcasts/{id} is rate-limit exempt precisely so we can poll it. */
const POLL_MS = 5_000;
const RECIPIENTS_PAGE = 50;

const AUDIENCES: BroadcastAudience[] = ["private", "groups", "all"];
const ACTIVE: BroadcastStatus[] = ["queued", "running"];
const RECIPIENT_FILTERS: (BroadcastRecipientStatus | null)[] = [null, "pending", "sent", "failed", "skipped"];

const STATUS_TONE: Record<BroadcastStatus, Tone> = {
  queued: "info",
  running: "accent",
  paused: "warn",
  completed: "ok",
  cancelled: "neutral",
};

const RECIPIENT_TONE: Record<BroadcastRecipientStatus, Tone> = {
  pending: "neutral",
  sent: "ok",
  failed: "bad",
  skipped: "warn",
};

/** Codes the bot documents; anything else is shown raw so a new code can't break the page. */
const KNOWN_PAUSE_REASONS = ["manual", "consecutive_failures", "client_disconnected"] as const;
const KNOWN_ERROR_CODES = [
  "not_on_whatsapp",
  "blocked",
  "invalid_address",
  "transport_error",
  "opted_out",
  "cloud_window",
  "user_deleted",
  "unknown_client",
  "not_whitelisted",
  "opted_out_campaign",
  "no_region",
  "generation_failed",
] as const;

const CONTROL_TOAST = {
  pause: "pausedToast",
  resume: "resumedToast",
  cancel: "cancelledToast",
} as const satisfies Record<BroadcastControl, string>;

function isActive(b: Broadcast): boolean {
  return ACTIVE.includes(b.status);
}

/**
 * Fold a fresh first page into the loaded list: page 1 in the bot's order, then every
 * already-loaded item it doesn't contain, in their existing order. Broadcasts are only
 * ever added at the head (newest first, never deleted), so the result stays a
 * contiguous prefix of the full list and `length` stays a valid "Load more" offset.
 */
function mergeFirstPage(items: Broadcast[], firstPage: Broadcast[]): Broadcast[] {
  const ids = new Set(firstPage.map((b) => b.id));
  return [...firstPage, ...items.filter((b) => !ids.has(b.id))];
}

/** Append a later page, skipping anything already listed. */
function appendNew(items: Broadcast[], page: Broadcast[]): Broadcast[] {
  const ids = new Set(items.map((b) => b.id));
  return [...items, ...page.filter((b) => !ids.has(b.id))];
}

/** A previewed message, exactly as it will be sent. */
type Draft = {
  preview: BroadcastPreviewResponse;
  text: string;
  target: { audience: BroadcastAudience; platforms?: BroadcastPlatform[] };
  key: string;
};

/** Prepend/replace by id, keeping newest-first order for fresh items. */
function upsert(items: Broadcast[], next: Broadcast): Broadcast[] {
  return items.some((b) => b.id === next.id)
    ? items.map((b) => (b.id === next.id ? next : b))
    : [next, ...items];
}

export function Broadcasts({
  botId,
  initial,
  total: initialTotal,
  pageSize,
  platforms,
  timeZone,
}: {
  botId: string;
  initial: Broadcast[];
  total: number;
  pageSize: number;
  platforms: BroadcastPlatformsResponse["platforms"];
  /** The bot's broadcast_timezone (IANA); every time on the tab renders in it. */
  timeZone: string;
}) {
  const t = useTranslations("Broadcasts");
  const common = useTranslations("Common");
  const f = useFormatter();

  const tErr = useTranslations("Errors");

  const [items, setItems] = useState<Broadcast[]>(initial);
  const [total, setTotal] = useState(initialTotal);
  const [text, setText] = useState("");
  const [audience, setAudience] = useState<BroadcastAudience>("private");
  const [selected, setSelected] = useState<BroadcastPlatform[]>([]);
  // What the confirm modal shows and sends. Kept after close (only `confirmOpen` flips)
  // so the content doesn't collapse to "Send to 0" during the exit animation.
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  // The idempotency key belongs to the composed message, not to one modal instance:
  // closing the modal after a timeout and re-sending the same message must replay the
  // same broadcast, never create a second one. Cleared only once a create is confirmed.
  const [sendKey, setSendKey] = useState<{ sig: string; key: string } | null>(null);
  const [cancelTargetId, setCancelTargetId] = useState<string | null>(null);
  const [recipientsOfId, setRecipientsOfId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  // A poll failed: the list may be out of date, so don't let it lock the composer.
  const [stale, setStale] = useState(false);
  const [previewing, startPreview] = useTransition();
  const [sending, startSend] = useTransition();
  const [loadingMore, startLoadMore] = useTransition();
  const [refreshing, startRefresh] = useTransition();
  // Bumped by every pause/resume/cancel; a poll tick that started before one discards
  // its (now older) results instead of reverting the user's change.
  const controlSeq = useRef(0);

  // Only a manual broadcast blocks the composer: a scheduled send's delivery queues behind
  // whatever is sending, and the bot no longer 409s a manual one because of it. Older bots
  // never send scheduled_send_id, so they keep the old lock on any active broadcast.
  const active = items.find((b) => isActive(b) && !b.scheduled_send_id) ?? null;
  const locked = !!active && !stale;
  const trimmed = text.trim();
  const cancelTarget = cancelTargetId ? (items.find((b) => b.id === cancelTargetId) ?? null) : null;
  const recipientsOf = recipientsOfId ? (items.find((b) => b.id === recipientsOfId) ?? null) : null;

  const platformLabel = (p: BroadcastPlatform) => t(`platform.${p}`);
  const fmtDate = (iso: string | null) =>
    iso ? f.dateTime(parseBotDate(iso), { dateStyle: "medium", timeStyle: "short", timeZone }) : "—";

  /** Merge a fresh first page in without dropping pages loaded via "Load more". */
  const refresh = useCallback(async (): Promise<boolean> => {
    try {
      const res = await listBroadcastsAction(botId, pageSize, 0);
      if (!res.ok) {
        toast.error(res.error);
        return false;
      }
      setItems((cur) => mergeFirstPage(cur, res.data.broadcasts));
      setTotal(res.data.total);
      setStale(false);
      return true;
    } catch {
      toast.error(tErr("actionFailed"));
      return false;
    }
  }, [botId, pageSize, tErr]);

  // Poll every active broadcast while any exists; stops once none is queued/running.
  const activeKey = items
    .filter(isActive)
    .map((b) => b.id)
    .join(",");
  useEffect(() => {
    if (!activeKey) return;
    const ids = activeKey.split(",");
    const id = setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      const seq = controlSeq.current;
      let results: BroadcastResult[];
      try {
        results = await Promise.all(ids.map((bid) => getBroadcastAction(botId, bid)));
      } catch {
        setStale(true);
        return;
      }
      if (seq !== controlSeq.current) return;
      setStale(results.some((r) => !r.ok));
      setItems((cur) => results.reduce((acc, r) => (r.ok ? upsert(acc, r.broadcast) : acc), cur));
    }, POLL_MS);
    return () => clearInterval(id);
  }, [botId, activeKey]);

  const togglePlatform = (p: BroadcastPlatform) =>
    setSelected((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]));

  const onPreview = () => {
    const target = { audience, platforms: selected.length > 0 ? selected : undefined };
    const sig = JSON.stringify({ text: trimmed, ...target });
    startPreview(async () => {
      try {
        const res = await previewBroadcastAction(botId, target);
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        const key = sendKey?.sig === sig ? sendKey.key : newUuid();
        setSendKey({ sig, key });
        setDraft({ preview: res.preview, text: trimmed, target, key });
        setConfirmOpen(true);
      } catch {
        toast.error(tErr("actionFailed"));
      }
    });
  };

  const onSend = () => {
    if (!draft) return;
    const input = { ...draft.target, text: draft.text, idempotencyKey: draft.key };
    startSend(async () => {
      try {
        let res = await createBroadcastAction(botId, input);
        // We stopped waiting, so the bot may or may not have created it. Re-sending the
        // SAME key is definitive: the bot replays an existing broadcast, and a create
        // that is still committing holds the advisory lock, so the retry waits for it
        // and then finds it by key instead of inserting a second one.
        if (!res.ok && res.unknown) res = await createBroadcastAction(botId, input);
        if (!res.ok) {
          toast.error(res.unknown ? t("sendTimedOut") : res.error);
          return;
        }
        const created = res.broadcast;
        // A replayed key returns a broadcast we may already list.
        if (!items.some((b) => b.id === created.id)) setTotal((n) => n + 1);
        setItems((cur) => upsert(cur, created));
        setSendKey(null);
        setConfirmOpen(false);
        setText("");
        toast.success(t("queuedToast"));
      } catch {
        toast.error(tErr("actionFailed"));
      }
    });
  };

  /** Returns whether the bot accepted the change. */
  const control = async (b: Broadcast, action: BroadcastControl): Promise<boolean> => {
    controlSeq.current += 1;
    setBusyId(b.id);
    try {
      const res = await controlBroadcastAction(botId, b.id, action);
      if (res.ok) {
        setItems((cur) => upsert(cur, res.broadcast));
        toast.success(t(CONTROL_TOAST[action]));
        return true;
      }
      // Usually a 409: the broadcast moved on (e.g. finished) since we last looked.
      toast.error(res.error);
      void refresh();
      return false;
    } catch {
      toast.error(tErr("actionFailed"));
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const onLoadMore = () => {
    startLoadMore(async () => {
      try {
        let head: Broadcast[] | null = null;
        let res = await listBroadcastsAction(botId, pageSize, items.length);
        if (res.ok && res.data.total > total) {
          // Broadcasts were created elsewhere, shifting every offset. Pull the new head
          // in first, then ask again from the corrected position.
          const first = await listBroadcastsAction(botId, pageSize, 0);
          if (first.ok) {
            head = first.data.broadcasts;
            res = await listBroadcastsAction(botId, pageSize, mergeFirstPage(items, head).length);
          }
        }
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        const page = res.data.broadcasts;
        setItems((cur) => appendNew(head ? mergeFirstPage(cur, head) : cur, page));
        setTotal(res.data.total);
      } catch {
        toast.error(tErr("actionFailed"));
      }
    });
  };

  const fmtDuration = (seconds: number) => {
    if (seconds < 60) return t("durationUnderMinute");
    const d = Math.floor(seconds / 86_400);
    const h = Math.floor((seconds % 86_400) / 3_600);
    const m = Math.floor((seconds % 3_600) / 60);
    const parts = [
      d > 0 && t("durationDays", { count: d }),
      h > 0 && t("durationHours", { count: h }),
      d === 0 && m > 0 && t("durationMinutes", { count: m }),
    ].filter(Boolean);
    return parts.slice(0, 2).join(" ");
  };

  return (
    <div className="mx-auto max-w-[1400px] px-4 pb-24 pt-6 md:px-6 md:pb-6">
      {/* Composer */}
      <div className="card p-4 md:p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-[14px] font-semibold tracking-tight">{t("composeTitle")}</h3>
            <p className="mt-0.5 text-[12.5px] text-[var(--fg-2)]">{t("composeHint")}</p>
          </div>
        </div>

        {stale && active && (
          <div
            className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 text-[12px] leading-snug"
            style={{
              background: "rgba(239,107,107,0.08)",
              border: "1px solid rgba(239,107,107,0.25)",
              color: "#fca5a5",
            }}
          >
            <span className="flex items-start gap-2">
              <Icon name="alert" size={14} className="mt-px shrink-0" />
              {t("staleNotice")}
            </span>
            <Button variant="ghost" size="xs" icon="refresh" loading={refreshing} onClick={() => startRefresh(async () => void (await refresh()))}>
              {common("refresh")}
            </Button>
          </div>
        )}

        {locked && (
          <div
            className="mt-3 flex items-start gap-2 rounded-lg px-3 py-2 text-[12px] leading-snug"
            style={{
              background: "rgba(245,180,84,0.08)",
              border: "1px solid rgba(245,180,84,0.25)",
              color: "#fcd34d",
            }}
          >
            <Icon name="alertCircle" size={14} className="mt-px shrink-0" />
            <span>{t("activeNotice")}</span>
          </div>
        )}

        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={MAX_TEXT}
          disabled={locked}
          placeholder={t("textPlaceholder")}
          className="input mt-3 min-h-[120px] w-full resize-y py-2 leading-relaxed"
        />
        <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[var(--fg-3)]">
          <span>{t("footerNote")}</span>
          <span className="font-mono tabular-nums">
            {f.number(text.length)} / {f.number(MAX_TEXT)}
          </span>
        </div>

        <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-wrap items-end gap-5">
            <div>
              <div className="mb-1.5 text-[12px] font-semibold">{t("audienceLabel")}</div>
              <div className="inline-flex rounded-md border border-[var(--line)] p-0.5">
                {AUDIENCES.map((a) => (
                  <button
                    key={a}
                    type="button"
                    aria-pressed={audience === a}
                    disabled={locked}
                    onClick={() => setAudience(a)}
                    className={cn(
                      "rounded px-3 py-1 text-[12.5px] transition-colors",
                      audience === a
                        ? "bg-[rgba(91,140,255,0.14)] text-[#a8c0ff]"
                        : "text-[var(--fg-2)] hover:text-[var(--fg-0)]",
                    )}
                  >
                    {t(`audience.${a}`)}
                  </button>
                ))}
              </div>
            </div>

            {platforms.length > 0 && (
              <div>
                <div className="mb-1.5 text-[12px] font-semibold">{t("platformsLabel")}</div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 py-1">
                  {platforms.map(({ platform, reachable }) => (
                    <label
                      key={platform}
                      title={reachable ? undefined : t("platformUnreachable")}
                      className={cn(
                        "flex items-center gap-2 text-[12.5px]",
                        reachable ? "cursor-pointer text-[var(--fg-1)]" : "cursor-not-allowed text-[var(--fg-3)] line-through",
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={selected.includes(platform)}
                        disabled={!reachable || locked}
                        onChange={() => togglePlatform(platform)}
                        className="h-3.5 w-3.5 accent-[var(--acc)]"
                      />
                      {platformLabel(platform)}
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>

          <Button
            variant="primary"
            icon="eye"
            onClick={onPreview}
            loading={previewing}
            disabled={locked || trimmed.length === 0}
          >
            {t("preview")}
          </Button>
        </div>
        {platforms.length > 0 && selected.length === 0 && (
          <div className="mt-2 text-[11.5px] text-[var(--fg-3)]">{t("allReachableNote")}</div>
        )}
      </div>

      {/* History */}
      <div className="card mt-5 overflow-hidden">
        <div className="hairline-b flex items-center justify-between gap-3 px-5 py-3">
          <div className="flex items-center gap-3">
            <h3 className="text-[13.5px] font-semibold tracking-tight">{t("history")}</h3>
            <span className="font-mono text-[11.5px] text-[var(--fg-3)]">{f.number(total)}</span>
            <span className="hidden text-[11.5px] text-[var(--fg-3)] sm:inline">{t("timesIn", { zone: timeZone })}</span>
          </div>
          <Button
            variant="ghost"
            size="xs"
            icon="refresh"
            loading={refreshing}
            onClick={() => startRefresh(async () => void (await refresh()))}
          >
            {common("refresh")}
          </Button>
        </div>

        {items.length === 0 ? (
          <EmptyState icon="send" title={t("emptyTitle")} hint={t("emptyHint")} />
        ) : (
          <div className="divide-y divide-[var(--line)]">
            {items.map((b) => (
              <BroadcastRow
                key={b.id}
                b={b}
                busy={busyId === b.id}
                fmtDate={fmtDate}
                timeZone={timeZone}
                sendsHref={`/bots/${botId}/scheduled-sends`}
                platformLabel={platformLabel}
                onPause={() => void control(b, "pause")}
                onResume={() => void control(b, "resume")}
                onCancel={() => setCancelTargetId(b.id)}
                onRecipients={() => setRecipientsOfId(b.id)}
              />
            ))}
          </div>
        )}

        {items.length < total && (
          <div className="hairline-t flex justify-center px-4 py-3">
            <Button variant="ghost" size="sm" onClick={onLoadMore} loading={loadingMore}>
              {t("loadMore")}
            </Button>
          </div>
        )}
      </div>

      {/* Preview → confirm */}
      <Modal
        open={confirmOpen}
        onClose={() => !sending && setConfirmOpen(false)}
        title={t("confirmTitle")}
        width={560}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmOpen(false)} disabled={sending}>
              {common("cancel")}
            </Button>
            <Button
              variant="primary"
              icon="send"
              onClick={onSend}
              loading={sending}
              disabled={!draft || draft.preview.total_recipients === 0}
            >
              {t("sendN", { count: draft?.preview.total_recipients ?? 0 })}
            </Button>
          </>
        }
      >
        {draft && (
          <PreviewBody
            preview={draft.preview}
            text={draft.text}
            platformLabel={platformLabel}
            eta={fmtDuration(draft.preview.estimated_baileys_seconds)}
          />
        )}
      </Modal>

      {/* Cancel confirm */}
      <Modal
        open={!!cancelTarget}
        onClose={() => setCancelTargetId(null)}
        title={t("cancelTitle")}
        footer={
          <>
            <Button variant="ghost" onClick={() => setCancelTargetId(null)}>
              {t("keepGoing")}
            </Button>
            <Button
              variant="danger"
              icon="x"
              loading={!!cancelTarget && busyId === cancelTarget.id}
              onClick={async () => {
                if (!cancelTarget) return;
                // Stay open on failure so the error isn't mistaken for a cancel.
                if (await control(cancelTarget, "cancel")) setCancelTargetId(null);
              }}
            >
              {t("cancelBroadcast")}
            </Button>
          </>
        }
      >
        <p className="text-[13px] leading-relaxed text-[var(--fg-1)]">
          {t("cancelConfirm", { count: cancelTarget?.counts.pending ?? 0 })}
        </p>
      </Modal>

      {recipientsOf && (
        <RecipientsModal
          key={recipientsOf.id}
          botId={botId}
          broadcast={recipientsOf}
          onClose={() => setRecipientsOfId(null)}
          fmtDate={fmtDate}
          platformLabel={platformLabel}
        />
      )}
    </div>
  );
}

function BroadcastRow({
  b,
  busy,
  fmtDate,
  timeZone,
  sendsHref,
  platformLabel,
  onPause,
  onResume,
  onCancel,
  onRecipients,
}: {
  b: Broadcast;
  busy: boolean;
  fmtDate: (iso: string | null) => string;
  timeZone: string;
  sendsHref: string;
  platformLabel: (p: BroadcastPlatform) => string;
  onPause: () => void;
  onResume: () => void;
  onCancel: () => void;
  onRecipients: () => void;
}) {
  const t = useTranslations("Broadcasts");
  const f = useFormatter();
  const { counts } = b;
  const pct = (n: number) => (counts.total > 0 ? (n / counts.total) * 100 : 0);
  const pr = b.pause_reason;
  const reason = pr ? (isKnown(KNOWN_PAUSE_REASONS, pr) ? t(`pauseReason.${pr}`) : pr) : null;

  return (
    <div className="px-4 py-4 md:px-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={STATUS_TONE[b.status]}>
              {b.status === "running" && <span className="dot dot-info" style={{ width: 6, height: 6 }} />}
              {t(`status.${b.status}`)}
            </Badge>
            {reason && <span className="text-[11.5px] text-[#fcd34d]">{reason}</span>}
            {b.scheduled_send_id && (
              <Link href={sendsHref} className="transition-opacity hover:opacity-80">
                <Badge tone="accent">
                  <Icon name="clock" size={11} />
                  {t("fromScheduledSend")}
                </Badge>
              </Link>
            )}
            <span className="text-[11.5px] text-[var(--fg-3)]">
              {t(`audience.${b.audience}`)} · {b.platforms.map(platformLabel).join(", ")}
            </span>
          </div>
          <p className="mt-2 line-clamp-2 whitespace-pre-wrap break-words text-[13px] leading-snug text-[var(--fg-0)]">
            {b.text}
          </p>
          <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[11px] text-[var(--fg-3)]">
            <span>{t("createdAt", { date: fmtDate(b.created_at) })}</span>
            {b.started_at && <span>{t("startedAt", { date: fmtDate(b.started_at) })}</span>}
            {b.finished_at && <span>{t("finishedAt", { date: fmtDate(b.finished_at) })}</span>}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <Button variant="ghost" size="xs" icon="users" onClick={onRecipients}>
            {t("recipients")}
          </Button>
          {isActive(b) && (
            <Button variant="secondary" size="xs" icon="clock" onClick={onPause} loading={busy}>
              {t("pause")}
            </Button>
          )}
          {b.status === "paused" && (
            <Button variant="secondary" size="xs" icon="send" onClick={onResume} loading={busy}>
              {t("resume")}
            </Button>
          )}
          {(isActive(b) || b.status === "paused") && (
            <Button variant="ghost" size="xs" icon="x" onClick={onCancel} disabled={busy}>
              {t("cancel")}
            </Button>
          )}
        </div>
      </div>

      {/* Progress: sent / failed / skipped segments over the snapshot total. */}
      <div className="mt-3 flex h-1.5 overflow-hidden rounded-full bg-[rgba(255,255,255,0.06)]">
        <div style={{ width: `${pct(counts.sent)}%`, background: "#34d399" }} />
        <div style={{ width: `${pct(counts.failed)}%`, background: "#ef6b6b" }} />
        <div style={{ width: `${pct(counts.skipped)}%`, background: "rgba(245,180,84,0.6)" }} />
      </div>
      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11.5px] text-[var(--fg-2)]">
        <span className="font-mono tabular-nums">
          {t("progress", { done: counts.sent + counts.failed + counts.skipped, total: counts.total })}
        </span>
        <span>{t("countSent", { count: counts.sent })}</span>
        {counts.failed > 0 && <span className="text-rose-300">{t("countFailed", { count: counts.failed })}</span>}
        {counts.skipped > 0 && <span>{t("countSkipped", { count: counts.skipped })}</span>}
        {counts.pending > 0 && <span>{t("countPending", { count: counts.pending })}</span>}
      </div>
      {b.per_platform.length > 1 && (
        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[11px] text-[var(--fg-3)]">
          {b.per_platform.map((p) => (
            <span key={p.platform}>
              {platformLabel(p.platform)} {f.number(p.sent)}/{f.number(p.total)}
            </span>
          ))}
        </div>
      )}
      <NextMessage b={b} timeZone={timeZone} platformLabel={platformLabel} />
    </div>
  );
}

/**
 * "Next message ~09:00 · waiting for the send window", per waiting lane of a running
 * broadcast, in the bot's zone. The 5 s poll refreshes the fields; `now` ticks for the
 * relative part. Nothing while the lane sends, or on bots that predate the fields.
 */
function NextMessage({
  b,
  timeZone,
  platformLabel,
}: {
  b: Broadcast;
  timeZone: string;
  platformLabel: (p: BroadcastPlatform) => string;
}) {
  const t = useTranslations("Broadcasts");
  const f = useFormatter();
  const now = useNow({ updateInterval: 15_000 });
  const etas = laneEtas(b);
  if (etas.length === 0) return null;
  const many = b.per_platform.length > 1;

  return (
    <div className="mt-1.5 space-y-0.5">
      {etas.map((e) => {
        const time = f.dateTime(
          e.at,
          sameDay(e.at, now, timeZone)
            ? { timeStyle: "short", timeZone }
            : { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone },
        );
        const soon = e.at.getTime() - now.getTime() < 3_600_000;
        const reason = e.reason ? (isKnown(KNOWN_WAIT_REASONS, e.reason) ? t(`waitingFor.${e.reason}`) : e.reason) : null;
        return (
          <div key={e.platform} className="flex flex-wrap items-center gap-1.5 text-[12px] text-[var(--fg-1)]">
            <Icon name="clock" size={12} className="text-[#a8c0ff]" />
            {many && <span className="text-[var(--fg-3)]">{platformLabel(e.platform)}:</span>}
            <span>{t("nextMessage", { time })}</span>
            {soon && <span className="text-[var(--fg-3)]">({f.relativeTime(e.at, now)})</span>}
            {reason && <span className="text-[var(--fg-2)]">· {reason}</span>}
          </div>
        );
      })}
    </div>
  );
}

function PreviewBody({
  preview,
  text,
  platformLabel,
  eta,
}: {
  preview: BroadcastPreviewResponse;
  text: string;
  platformLabel: (p: BroadcastPlatform) => string;
  eta: string;
}) {
  const t = useTranslations("Broadcasts");
  const f = useFormatter();
  const hasBaileys = preview.per_platform.some((p) => p.platform === "baileys" && p.recipients > 0);
  const excluded = (
    [
      { key: "excludedOptedOut", n: preview.opted_out },
      { key: "excludedNotWhitelisted", n: preview.not_whitelisted },
      { key: "excludedNoPlatform", n: preview.no_selected_platform },
      { key: "excludedCloudWindow", n: preview.skipped_cloud_window },
      { key: "excludedUnknownClient", n: preview.skipped_unknown_client },
    ] as const
  ).filter((e) => e.n > 0);

  return (
    <div className="space-y-4 text-[13px]">
      <div>
        <div className="font-mono text-[26px] font-semibold tabular-nums tracking-tight">
          {f.number(preview.total_recipients)}
        </div>
        <div className="text-[12px] text-[var(--fg-2)]">
          {t("previewRecipients", { audience: t(`audience.${preview.audience}`) })}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {preview.per_platform.map((p) => (
          <Badge key={p.platform}>
            {platformLabel(p.platform)} · {f.number(p.recipients)}
          </Badge>
        ))}
      </div>

      {excluded.length > 0 && (
        <div>
          <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-3)]">
            {t("excludedTitle")}
          </div>
          <ul className="space-y-0.5 text-[12.5px] text-[var(--fg-2)]">
            {excluded.map((e) => (
              <li key={e.key}>{t(e.key, { count: e.n })}</li>
            ))}
          </ul>
        </div>
      )}

      {hasBaileys && (
        <div
          className="flex items-start gap-2 rounded-lg px-3 py-2 text-[12px] leading-snug"
          style={{ background: "rgba(91,140,255,0.08)", border: "1px solid rgba(91,140,255,0.25)" }}
        >
          <Icon name="clock" size={14} className="mt-px shrink-0 text-[#a8c0ff]" />
          <span className="text-[var(--fg-1)]">{t("etaNote", { eta })}</span>
        </div>
      )}

      <div>
        <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-3)]">
          {t("messageTitle")}
        </div>
        <div className="scroll max-h-[200px] overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-[var(--line)] bg-[var(--bg-2)]/40 px-3 py-2 text-[12.5px] leading-relaxed">
          {text}
          <div className="mt-2 text-[var(--fg-3)]">{t("footerAppended")}</div>
        </div>
      </div>
    </div>
  );
}

export function RecipientsModal({
  botId,
  broadcast,
  onClose,
  fmtDate,
  platformLabel,
}: {
  botId: string;
  broadcast: Broadcast;
  onClose: () => void;
  fmtDate: (iso: string | null) => string;
  platformLabel: (p: BroadcastPlatform) => string;
}) {
  const t = useTranslations("Broadcasts");
  const f = useFormatter();
  const [filter, setFilter] = useState<BroadcastRecipientStatus | null>(null);
  const [offset, setOffset] = useState(0);
  const [rows, setRows] = useState<BroadcastRecipient[]>([]);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loading, startLoad] = useTransition();
  const tErr = useTranslations("Errors");
  // Only the latest request may write: a slow response for the previous filter or page
  // must not render under the current one.
  const reqSeq = useRef(0);
  const broadcastId = broadcast.id;

  const load = useCallback(
    (status: BroadcastRecipientStatus | null, at: number) => {
      const seq = ++reqSeq.current;
      startLoad(async () => {
        try {
          const res = await listRecipientsAction(botId, broadcastId, status, RECIPIENTS_PAGE, at);
          if (seq !== reqSeq.current) return;
          if (res.ok) {
            setRows(res.data.recipients);
            setTotal(res.data.total);
            setError(null);
          } else {
            setError(res.error);
          }
        } catch {
          if (seq === reqSeq.current) setError(tErr("actionFailed"));
        }
      });
    },
    [botId, broadcastId, tErr],
  );

  useEffect(() => {
    load(filter, offset);
  }, [load, filter, offset]);

  const errorLabel = (code: string) => {
    if (isKnown(KNOWN_ERROR_CODES, code)) return t(`errorCode.${code}`);
    // The consumer records a non-2xx send as http_<status>, e.g. http_500.
    const http = /^http_(\d{3})$/.exec(code);
    return http ? t("errorCodeHttp", { status: http[1] }) : code;
  };

  return (
    <Modal open onClose={onClose} title={t("recipientsTitle")} width={760}>
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        {RECIPIENT_FILTERS.map((s) => (
          <button
            key={s ?? "all"}
            type="button"
            aria-pressed={filter === s}
            disabled={loading}
            onClick={() => {
              setFilter(s);
              setOffset(0);
            }}
            className={cn(
              "rounded-md border px-2.5 py-1 text-[12px] transition-colors",
              filter === s
                ? "border-[rgba(91,140,255,0.30)] bg-[rgba(91,140,255,0.12)] text-[#a8c0ff]"
                : "border-[var(--line)] text-[var(--fg-2)] hover:text-[var(--fg-0)]",
            )}
          >
            {s ? t(`recipientStatus.${s}`) : t("filterAll")}
            {s && <span className="ml-1.5 font-mono text-[var(--fg-3)]">{f.number(broadcast.counts[s])}</span>}
          </button>
        ))}
        {loading && <Icon name="loader" size={14} className="spin ml-1 text-[var(--fg-3)]" />}
      </div>

      {error ? (
        <div className="font-mono text-[12px] text-rose-300">{error}</div>
      ) : (
        <div className="scroll max-h-[420px] overflow-auto rounded-lg border border-[var(--line)]">
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="bg-[var(--bg-2)]/30 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--fg-3)]">
                <th className="px-3 py-2 text-left">{t("colRecipient")}</th>
                <th className="px-3 py-2 text-left">{t("colPlatform")}</th>
                <th className="px-3 py-2 text-left">{t("colStatus")}</th>
                <th className="px-3 py-2 text-right">{t("colAttempts")}</th>
                <th className="px-3 py-2 text-left">{t("colSentAt")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {rows.length === 0 && !loading && (
                <tr>
                  <td colSpan={5} className="px-3 py-8 text-center text-[var(--fg-3)]">
                    {t("noRecipients")}
                  </td>
                </tr>
              )}
              {rows.map((r) => (
                <tr key={`${r.platform}:${r.address}`}>
                  <td className="px-3 py-2">
                    <div className="max-w-[240px] truncate font-medium">{r.name ?? r.address}</div>
                    {r.name && <div className="max-w-[240px] truncate font-mono text-[11px] text-[var(--fg-3)]">{r.address}</div>}
                  </td>
                  <td className="px-3 py-2 text-[var(--fg-2)]">{platformLabel(r.platform)}</td>
                  <td className="px-3 py-2">
                    <Badge tone={RECIPIENT_TONE[r.status]}>{t(`recipientStatus.${r.status}`)}</Badge>
                    {r.error_code && (
                      <div className="mt-0.5 text-[11px] text-[var(--fg-3)]">{errorLabel(r.error_code)}</div>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-[var(--fg-2)]">{r.attempts}</td>
                  <td className="px-3 py-2 font-mono text-[11.5px] text-[var(--fg-2)]">{fmtDate(r.sent_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {total > RECIPIENTS_PAGE && (
        <div className="mt-3 flex items-center justify-between text-[12px] text-[var(--fg-3)]">
          <span className="font-mono">
            {t("pageRange", {
              from: offset + 1,
              to: Math.min(offset + RECIPIENTS_PAGE, total),
              total,
            })}
          </span>
          <div className="flex gap-1.5">
            <Button
              variant="ghost"
              size="xs"
              icon="chevronLeft"
              disabled={offset === 0 || loading}
              onClick={() => setOffset((o) => Math.max(0, o - RECIPIENTS_PAGE))}
            >
              {t("prev")}
            </Button>
            <Button
              variant="ghost"
              size="xs"
              iconRight="chevronRight"
              disabled={offset + RECIPIENTS_PAGE >= total || loading}
              onClick={() => setOffset((o) => o + RECIPIENTS_PAGE)}
            >
              {t("next")}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
