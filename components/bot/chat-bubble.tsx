"use client";

import { useLocale, useTranslations } from "next-intl";

import { BotAvatar } from "@/components/primitives";
import { parseBotDate } from "@/lib/utils";

/** Today → "14:05", otherwise "Oct 7". Bot timestamps are naive UTC, hence parseBotDate. */
export function fmtTime(iso: string | null, locale: string): string {
  if (!iso) return "";
  const d = parseBotDate(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  return d.toLocaleDateString(locale, { month: "short", day: "numeric" });
}

/** One transcript message: the bot's on the right with its avatar, the user's on the left. */
export function ChatBubble({
  role,
  content,
  senderName,
  timestamp,
  botName,
  botColor,
  isGroup,
}: {
  role: string;
  content: string;
  senderName: string | null;
  timestamp: string | null;
  botName: string;
  botColor: string;
  isGroup: boolean;
}) {
  const isBot = role === "assistant";
  const t = useTranslations("Conversations");
  const locale = useLocale();
  const time = fmtTime(timestamp, locale);
  return (
    <div className={`flex gap-3 ${isBot ? "flex-row-reverse" : ""}`}>
      {isBot && <BotAvatar name={botName} color={botColor} size={28} />}
      <div className="max-w-[78%]">
        <div className={`mb-1 text-[10.5px] uppercase tracking-wider text-[var(--fg-3)] ${isBot ? "text-right" : ""}`}>
          {isBot ? (
            botName
          ) : isGroup && senderName ? (
            <span className="font-semibold normal-case text-[var(--fg-2)]">{senderName}</span>
          ) : (
            t("user")
          )}
          {time && (
            <>
              {" · "}
              <span className="font-mono normal-case">{time}</span>
            </>
          )}
        </div>
        <div
          className={`bubble whitespace-pre-wrap rounded-xl px-4 py-2.5 text-[13px] ${isBot ? "rounded-tr-sm" : "rounded-tl-sm"}`}
          style={
            isBot
              ? { background: "rgba(91,140,255,0.06)", border: "1px solid rgba(91,140,255,0.18)", color: "var(--fg-0)" }
              : { background: "var(--bg-2)", border: "1px solid var(--line)", color: "var(--fg-0)" }
          }
        >
          {content}
        </div>
      </div>
    </div>
  );
}
