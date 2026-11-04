"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Icon } from "@/components/icon";
import type { ContactChannel, ContactLink } from "@/lib/contact-links";
import { cn } from "@/lib/utils";

const CHANNEL_META: Record<
  ContactChannel,
  { label: string; icon: string; bg: string; bgHover: string; color: string; border: string }
> = {
  // Same tints as the `ok` / `info` badge tones, so the brand colors sit inside the palette.
  whatsapp: {
    label: "WhatsApp",
    icon: "whatsapp",
    bg: "rgba(52,211,153,0.10)",
    bgHover: "rgba(52,211,153,0.16)",
    color: "#86efac",
    border: "rgba(52,211,153,0.25)",
  },
  telegram: {
    label: "Telegram",
    icon: "telegram",
    bg: "rgba(96,165,250,0.10)",
    bgHover: "rgba(96,165,250,0.16)",
    color: "#93c5fd",
    border: "rgba(96,165,250,0.25)",
  },
};

/** A split button: open the chat in a new tab, or copy its link to share. */
function ContactButton({ link, stretch }: { link: ContactLink; stretch: boolean }) {
  const t = useTranslations("BotContact");
  const m = CHANNEL_META[link.channel];
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link.url);
    } catch {
      toast.error(t("copyFailed"));
      return;
    }
    toast.success(t("linkCopied", { channel: m.label }));
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div
      className={cn("group/contact inline-flex h-8 items-stretch overflow-hidden rounded-lg", stretch && "grow basis-44")}
      style={{ background: m.bg, border: `1px solid ${m.border}`, color: m.color }}
    >
      <a
        href={link.url}
        target="_blank"
        rel="noopener noreferrer"
        title={t("openIn", { channel: m.label })}
        className="contact-open flex min-w-0 flex-1 items-center gap-2 px-3 text-[13px] font-medium transition-colors"
        style={{ ["--contact-hover" as string]: m.bgHover }}
      >
        <Icon name={m.icon} size={15} className="shrink-0" />
        <span className="shrink-0">{m.label}</span>
        <span className="hidden truncate font-mono text-[11.5px] opacity-70 lg:inline">{link.handle}</span>
        <Icon name="arrowUpRight" size={13} className="ml-auto shrink-0 opacity-60" />
      </a>
      <button
        type="button"
        onClick={copy}
        title={t("copyLink")}
        aria-label={t("copyLinkFor", { channel: m.label })}
        className="contact-open flex w-8 shrink-0 items-center justify-center transition-colors"
        style={{ borderLeft: `1px solid ${m.border}`, ["--contact-hover" as string]: m.bgHover }}
      >
        <Icon name={copied ? "check" : "copy"} size={13} />
      </button>
    </div>
  );
}

/**
 * "Chat with the bot": one split button per channel the bot reports. Renders nothing
 * when there is no channel, so callers can mount it unconditionally.
 */
export function ContactActions({
  links,
  layout = "inline",
}: {
  links: ContactLink[];
  /** inline: sits in a header row. stacked: full-width buttons that wrap onto their own rows on narrow phones. */
  layout?: "inline" | "stacked";
}) {
  const t = useTranslations("BotContact");
  if (links.length === 0) return null;
  const stacked = layout === "stacked";
  return (
    <div className={cn("fade-rise", stacked ? "w-full" : "shrink-0")}>
      <div className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--fg-3)]">
        {t("title")}
      </div>
      <div className={cn("flex gap-2", stacked ? "w-full flex-wrap" : "flex-wrap justify-end")}>
        {links.map((link) => (
          <ContactButton key={link.channel} link={link} stretch={stacked} />
        ))}
      </div>
    </div>
  );
}
