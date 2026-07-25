"use client";

import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Icon } from "@/components/icon";
import { BotAvatar, ChannelPill, EmptyState } from "@/components/primitives";
import { loadMessagesAction, loadUsersAction } from "@/lib/actions/conversations";
import type { Message, UserSummary, UsersResponse } from "@/lib/bot-api";
import { cn } from "@/lib/utils";

const MSG_PAGE = 50;

type AddressFields = Pick<UserSummary, "whatsapp_jid" | "phone">;

/**
 * Human-readable address for a conversation.
 *
 * A WhatsApp LID (`109994229891095@lid`) is an opaque account id, NOT a phone
 * number — never prefix it with "+". We show the real phone once the bot has
 * resolved one, and label the LID honestly otherwise. Deliberately keys off
 * `whatsapp_jid` and never reads `whatsapp_lid`: on a row the backend merged,
 * that column holds whatever the old JID was, which may be an
 * `@s.whatsapp.net` JID rather than a LID.
 */
function useAddress() {
  const t = useTranslations("Conversations");
  return useCallback(
    (u: AddressFields): string => {
      const jid = u.whatsapp_jid;
      if (jid.endsWith("@g.us")) return jid.replace(/@g\.us$/, "");
      if (jid.startsWith("tg:")) return jid;

      const phone = u.phone?.trim();
      if (phone) return phone.startsWith("+") ? phone : `+${phone}`;

      const local = jid.replace(/@.*$/, "");
      if (jid.endsWith("@s.whatsapp.net")) return `+${local}`;
      if (jid.endsWith("@lid")) return t("lid", { id: local });
      return local;
    },
    [t],
  );
}

function fmtTime(iso: string | null, locale: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  return d.toLocaleDateString(locale, { month: "short", day: "numeric" });
}

function ConvTypeBadge({ type }: { type: "private" | "group" }) {
  const t = useTranslations("Conversations");
  if (type === "group") {
    return (
      <span
        className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] font-medium"
        style={{ background: "rgba(176,107,255,0.10)", color: "#d4b5ff", border: "1px solid rgba(176,107,255,0.25)" }}
      >
        <Icon name="users" size={10} /> {t("typeGroup")}
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] font-medium"
      style={{ background: "rgba(255,255,255,0.04)", color: "var(--fg-2)", border: "1px solid var(--line)" }}
    >
      <Icon name="user" size={10} /> {t("typePrivate")}
    </span>
  );
}

function Bubble({ msg, botName, botColor, isGroup }: { msg: Message; botName: string; botColor: string; isGroup: boolean }) {
  const isBot = msg.role === "assistant";
  const t = useTranslations("Conversations");
  const locale = useLocale();
  return (
    <div className={`flex gap-3 ${isBot ? "flex-row-reverse" : ""}`}>
      {isBot && <BotAvatar name={botName} color={botColor} size={28} />}
      <div className="max-w-[78%]">
        <div className={`mb-1 text-[10.5px] uppercase tracking-wider text-[var(--fg-3)] ${isBot ? "text-right" : ""}`}>
          {isBot ? (
            botName
          ) : isGroup && msg.sender_name ? (
            <span className="font-semibold normal-case text-[var(--fg-2)]">{msg.sender_name}</span>
          ) : (
            t("user")
          )}
          {" · "}
          <span className="font-mono normal-case">{fmtTime(msg.timestamp, locale)}</span>
        </div>
        <div
          className={`bubble whitespace-pre-wrap rounded-xl px-4 py-2.5 text-[13px] ${isBot ? "rounded-tr-sm" : "rounded-tl-sm"}`}
          style={
            isBot
              ? { background: "rgba(91,140,255,0.06)", border: "1px solid rgba(91,140,255,0.18)", color: "var(--fg-0)" }
              : { background: "var(--bg-2)", border: "1px solid var(--line)", color: "var(--fg-0)" }
          }
        >
          {msg.content}
        </div>
      </div>
    </div>
  );
}

export function Conversations({
  botId,
  botName,
  botColor,
  primaryChannel,
  initial,
  pageSize,
}: {
  botId: string;
  botName: string;
  botColor: string;
  primaryChannel: string;
  initial: UsersResponse;
  pageSize: number;
}) {
  const [users, setUsers] = useState<UserSummary[]>(initial.users);
  const usersTotal = initial.total;
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [q, setQ] = useState("");
  const t = useTranslations("Conversations");
  const common = useTranslations("Common");
  const f = useFormatter();
  const locale = useLocale();

  // On phones the list and transcript are separate screens; `view` picks which
  // one is on top. At md+ both panels show together, so `view` is inert there.
  const [view, setView] = useState<"list" | "thread">("list");
  const address = useAddress();

  const [activeJid, setActiveJid] = useState<string | undefined>(initial.users[0]?.whatsapp_jid);
  const active = users.find((u) => u.whatsapp_jid === activeJid);

  const [msgs, setMsgs] = useState<Message[]>([]);
  const [msgTotal, setMsgTotal] = useState(0);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const query = q.trim().toLowerCase();
  // Numbers are matched digits-only, so "+55 11 9…", "5511 9…" and "119…" all
  // hit the same row. The floor matters twice: an empty digit string (a lone
  // "+") would substring-match every row, and a single digit matches so much
  // it's noise rather than a filter.
  const queryDigits = query.replace(/\D/g, "");
  const filtered = users.filter((u) => {
    if (!query) return true;
    if ((u.name ?? "").toLowerCase().includes(query)) return true;
    if (u.whatsapp_jid.toLowerCase().includes(query)) return true;
    if ((u.whatsapp_lid ?? "").toLowerCase().includes(query)) return true;
    if (queryDigits.length < 2) return false;
    // Match the JID's local part too, not just `phone`. Whatever address() puts
    // on screen has to find its own row when pasted back — and until a bot ships
    // the `phone` field, the displayed "+55…" for a phone-JID row comes from the
    // JID alone, so searching `phone` would match nothing.
    const jidDigits = u.whatsapp_jid.replace(/@.*$/, "").replace(/\D/g, "");
    return (
      (u.phone ?? "").replace(/\D/g, "").includes(queryDigits) || jidDigits.includes(queryDigits)
    );
  });

  const loadMoreUsers = async () => {
    setLoadingUsers(true);
    const res = await loadUsersAction(botId, pageSize, users.length);
    setLoadingUsers(false);
    if (res.ok) setUsers((cur) => [...cur, ...res.data.users]);
    else toast.error(res.error);
  };

  const loadTranscript = useCallback(
    async (jid: string, offset: number) => {
      setLoadingMsgs(true);
      const res = await loadMessagesAction(botId, jid, MSG_PAGE, offset);
      setLoadingMsgs(false);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      // API returns newest-first; render chronologically (oldest at top).
      const chrono = [...res.data.messages].reverse();
      setMsgTotal(res.data.total);
      setMsgs((cur) => (offset === 0 ? chrono : [...chrono, ...cur]));
      if (offset === 0) {
        requestAnimationFrame(() => {
          if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        });
      }
    },
    [botId],
  );

  // Selecting a conversation is a user event, not a sync target — handle it directly.
  const select = useCallback(
    (jid: string) => {
      setActiveJid(jid);
      setMsgs([]);
      setMsgTotal(0);
      setView("thread"); // phones: navigate to the transcript screen
      void loadTranscript(jid, 0);
    },
    [loadTranscript],
  );

  // Load the initially-selected conversation once on mount (a legitimate data-fetch
  // effect: it has no external state to sync, it kicks off an async load).
  useEffect(() => {
    const first = initial.users[0]?.whatsapp_jid;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (first) void loadTranscript(first, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const olderRemaining = Math.max(0, msgTotal - msgs.length);
  const isGroup = active?.conversation_type === "group";

  // Phones fill the viewport below the chrome: 132px = 52 app bar + 24 page padding +
  // 56 bottom nav; the safe-area insets cover the notch / home indicator on real devices.
  // Desktop keeps the original master/detail height.
  return (
    <div className="grid h-[calc(100dvh_-_132px_-_env(safe-area-inset-top)_-_env(safe-area-inset-bottom))] grid-cols-1 md:h-[calc(100vh_-_220px)] lg:grid-cols-[360px_1fr]">
      {/* Conversation list (phones: hidden once a thread is open) */}
      <div
        className={cn(
          "card mb-4 flex max-h-full flex-col overflow-hidden max-md:h-full lg:mb-0 lg:mr-4",
          view === "thread" && "max-md:hidden",
        )}
      >
        <div className="hairline-b flex flex-col gap-2.5 px-4 py-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h2 className="text-[13.5px] font-semibold tracking-tight">{t("title")}</h2>
              <span className="font-mono text-[11.5px] text-[var(--fg-3)]">{f.number(usersTotal)}</span>
            </div>
            <span className="text-[10.5px] uppercase tracking-wider text-[var(--fg-3)]">{t("readOnly")}</span>
          </div>
          <div className="relative">
            <Icon name="search" size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--fg-3)]" />
            <input
              className="input w-full pl-9"
              placeholder={t("searchPlaceholder")}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
        </div>
        <div className="scroll flex-1 overflow-y-auto">
          {filtered.length === 0 && <EmptyState icon="search" title={t("emptyTitle")} hint={t("emptyHint")} />}
          {filtered.map((c) => {
            const isActive = c.whatsapp_jid === activeJid;
            return (
              <button
                key={c.whatsapp_jid}
                onClick={() => select(c.whatsapp_jid)}
                className={`hairline-b flex w-full flex-col gap-1 px-4 py-3 text-left transition-colors last:border-b-0 ${isActive ? "bg-[var(--bg-2)]" : "hover:bg-[var(--bg-2)]/60"}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[13px] font-semibold">{c.name ?? address(c)}</span>
                  <span className="shrink-0 font-mono text-[11px] text-[var(--fg-3)]">{fmtTime(c.last_message_at, locale)}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <ConvTypeBadge type={c.conversation_type} />
                  <span title={c.whatsapp_jid} className="truncate font-mono text-[11px] text-[var(--fg-3)]">
                    {address(c)}
                  </span>
                </div>
                <div className="mt-0.5 font-mono text-[11.5px] text-[var(--fg-3)]">
                  {t("messagesCount", { count: c.message_count })}
                </div>
              </button>
            );
          })}
          {users.length < usersTotal && (
            <button
              onClick={loadMoreUsers}
              disabled={loadingUsers}
              className="flex w-full items-center justify-center gap-1.5 px-4 py-3 text-[12px] text-[var(--fg-2)] transition-colors hover:bg-[var(--bg-2)]/60 hover:text-[var(--fg-0)]"
            >
              <Icon name="chevronDown" size={12} />
              {loadingUsers ? common("loading") : t("loadMore", { count: usersTotal - users.length })}
            </button>
          )}
        </div>
      </div>

      {/* Transcript (phones: shown only after a conversation is opened) */}
      {active ? (
        <div
          className={cn(
            "card flex flex-col overflow-hidden max-md:h-full",
            view === "list" && "max-md:hidden",
          )}
        >
          <div className="hairline-b flex items-center justify-between gap-3 px-4 py-3 md:gap-4 md:px-5">
            <div className="flex min-w-0 items-center gap-3">
              <button
                onClick={() => setView("list")}
                aria-label={t("backToConversations")}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[var(--fg-1)] transition-colors hover:bg-[var(--bg-2)] hover:text-[var(--fg-0)] md:hidden"
                style={{ border: "1px solid var(--line)" }}
              >
                <Icon name="chevronLeft" size={18} />
              </button>
              <div
                className="flex h-9 w-9 items-center justify-center rounded-xl max-md:hidden"
                style={{ background: "var(--bg-2)", border: "1px solid var(--line)" }}
              >
                <Icon name={isGroup ? "users" : "user"} size={16} className="text-[var(--fg-2)]" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate text-[14px] font-semibold tracking-tight">
                    {active.name ?? address(active)}
                  </span>
                  <ConvTypeBadge type={active.conversation_type} />
                  <ChannelPill channel={primaryChannel} />
                </div>
                <div title={active.whatsapp_jid} className="truncate font-mono text-[12px] text-[var(--fg-3)]">
                  {address(active)} · {t("messagesCount", { count: active.message_count })}
                </div>
              </div>
            </div>
          </div>

          <div ref={scrollRef} className="scroll grid-bg flex-1 space-y-4 overflow-y-auto px-4 py-4 md:px-6 md:py-5" style={{ backgroundColor: "var(--bg-0)" }}>
            {olderRemaining > 0 && (
              <div className="flex justify-center">
                <button
                  onClick={() => active && loadTranscript(active.whatsapp_jid, msgs.length)}
                  disabled={loadingMsgs}
                  className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[11.5px] text-[var(--fg-2)] transition-colors hover:text-[var(--fg-0)]"
                  style={{ background: "var(--bg-2)", border: "1px solid var(--line)" }}
                >
                  <Icon name="history" size={12} />
                  {loadingMsgs ? common("loading") : t("loadEarlier", { count: olderRemaining })}
                </button>
              </div>
            )}
            {loadingMsgs && msgs.length === 0 && (
              <div className="flex justify-center py-12 text-[12.5px] text-[var(--fg-3)]">
                <Icon name="loader" size={16} className="spin" />
              </div>
            )}
            {!loadingMsgs && msgs.length === 0 && (
              <div className="flex justify-center py-12">
                <EmptyState icon="message" title={t("noMessagesTitle")} hint={t("noMessagesHint")} />
              </div>
            )}
            {msgs.map((m, i) => (
              <Bubble key={`${m.timestamp}-${i}`} msg={m} botName={botName} botColor={botColor} isGroup={!!isGroup} />
            ))}
          </div>

          <div className="hairline-t flex items-center gap-2 bg-[var(--bg-2)]/30 px-5 py-3 text-[11.5px] text-[var(--fg-3)]">
            <Icon name="eye" size={12} />
            {t("readOnlyFooter")}
          </div>
        </div>
      ) : (
        <div
          className={cn(
            "card flex items-center justify-center max-md:h-full",
            view === "list" && "max-md:hidden",
          )}
        >
          <EmptyState icon="message" title={t("selectTitle")} hint={t("selectHint")} />
        </div>
      )}
    </div>
  );
}
