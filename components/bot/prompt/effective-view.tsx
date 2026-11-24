"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/button";
import { Notice, Segmented } from "@/components/bot/controls";
import { Badge } from "@/components/primitives";
import { loadUsersAction } from "@/lib/actions/conversations";
import { getEffectivePromptAction } from "@/lib/actions/prompt";
import type { EffectivePrompt, Processes, PromptBlock, PromptChat, PromptSurface, UserSummary } from "@/lib/bot-api";
import { promptCodeMismatch } from "@/lib/prompt-shared";
import { cn, parseBotDate } from "@/lib/utils";

const CHATS: PromptChat[] = ["private", "group"];
const SURFACES: PromptSurface[] = ["whatsapp", "telegram", "web"];
/** How many chats the user picker offers (the first page of Conversations). */
const PICKER_LIMIT = 100;

/**
 * Read-only view of the exact instructions the model gets, built by the bot's own hooks,
 * one card per block in the order the model receives them.
 */
export function EffectiveView({
  botId,
  initial,
  initialError,
  supported = true,
  processes,
  reloadSignal,
  onEditSection,
}: {
  botId: string;
  initial: EffectivePrompt | null;
  initialError: string | null;
  /** False when the bot answered 404 on /admin/prompt/effective: nothing to query, so no form. */
  supported?: boolean;
  processes: Processes | null;
  /** Bumped by the workspace after any prompt change, to rebuild the view. */
  reloadSignal: number;
  /** A section key, or "whole_override" for the whole-prompt block. */
  onEditSection: (key: string) => void;
}) {
  const t = useTranslations("PromptWorkspace");
  const tErr = useTranslations("Errors");
  const f = useFormatter();
  const [chat, setChat] = useState<PromptChat>("private");
  const [surface, setSurface] = useState<PromptSurface>("whatsapp");
  const [jid, setJid] = useState("");
  const [data, setData] = useState<EffectivePrompt | null>(initial);
  const [error, setError] = useState<string | null>(initialError);
  // The bot refused this sample (422): a note, not an error.
  const [unavailable, setUnavailable] = useState(false);
  const [users, setUsers] = useState<UserSummary[] | null>(null);
  const [loading, startLoad] = useTransition();
  // Only the latest request may write, so a slow answer for an old selection can't win.
  const seq = useRef(0);

  const load = (query: { chat: PromptChat; surface: PromptSurface; jid?: string }) => {
    const mine = ++seq.current;
    startLoad(async () => {
      try {
        const res = await getEffectivePromptAction(botId, query);
        if (mine !== seq.current) return;
        if (res.ok) {
          setData(res.effective);
          setError(null);
          setUnavailable(false);
        } else {
          // Drop the old render: it belongs to the previous selection, not the one now shown.
          setData(null);
          setUnavailable(res.unavailable === true);
          setError(res.unavailable ? null : res.error);
        }
      } catch {
        if (mine !== seq.current) return;
        setData(null);
        setUnavailable(false);
        setError(tErr("actionFailed"));
      }
    });
  };

  const query = () => ({ chat, surface, jid: jid.trim() || undefined });

  // Rebuild after a prompt change elsewhere in the workspace (skip the first render: the
  // page already rendered `initial`).
  const firstSignal = useRef(reloadSignal);
  useEffect(() => {
    if (reloadSignal === firstSignal.current || !supported) return;
    load(query());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the signal triggers a reload
  }, [reloadSignal]);

  const pick = (next: { chat?: PromptChat; surface?: PromptSurface }) => {
    const c = next.chat ?? chat;
    // The bot has no group chats on the web surface (it answers 422).
    const s = c === "group" && (next.surface ?? surface) === "web" ? "whatsapp" : (next.surface ?? surface);
    setChat(c);
    setSurface(s);
    load({ chat: c, surface: s });
  };

  const loadUsers = async () => {
    if (users) return;
    const res = await loadUsersAction(botId, PICKER_LIMIT, 0);
    if (res.ok) setUsers(res.data.users);
    else toast.error(res.error);
  };

  const copy = async () => {
    if (!data) return;
    try {
      await navigator.clipboard.writeText(data.content);
      toast.success(t("copiedToast"));
    } catch {
      toast.error(tErr("actionFailed"));
    }
  };

  const mismatch = data ? promptCodeMismatch(data.prompt_code_hash, processes) : false;
  const byUser = jid.trim().length > 0;
  const locked = loading || !supported;

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-end gap-4 p-4">
        <Segmented
          label={t("chatLabel")}
          options={CHATS.map((c) => ({ value: c, label: t(`chat.${c}`) }))}
          value={chat}
          disabled={byUser || locked}
          onChange={(c) => pick({ chat: c })}
        />
        <Segmented
          label={t("surfaceLabel")}
          options={SURFACES.map((s) => ({ value: s, label: t(`surface.${s}`), disabled: s === "web" && chat === "group" }))}
          value={surface}
          disabled={byUser || locked}
          onChange={(s) => pick({ surface: s })}
        />
        <form
          className="min-w-[240px] flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            if (supported) load(query());
          }}
        >
          <div className="mb-1.5 text-[12px] font-semibold">{t("userLabel")}</div>
          <div className="flex gap-2">
            <input
              value={jid}
              onChange={(e) => {
                const next = e.target.value;
                // Emptying the field goes back to the sample render, so the user's stays off screen.
                if (!next.trim() && jid.trim()) load({ chat, surface });
                setJid(next);
              }}
              onFocus={() => supported && void loadUsers()}
              disabled={!supported}
              list={`effective-users-${botId}`}
              placeholder={t("userPlaceholder")}
              className="input flex-1 font-mono text-[12px]"
            />
            <datalist id={`effective-users-${botId}`}>
              {users?.map((u) => (
                <option key={u.whatsapp_jid} value={u.whatsapp_jid}>
                  {u.name ?? u.phone ?? u.whatsapp_jid}
                </option>
              ))}
            </datalist>
            <Button type="submit" size="sm" variant="secondary" icon="eye" loading={loading} disabled={!supported}>
              {t("render")}
            </Button>
          </div>
          <div className="mt-1 text-[11px] text-[var(--fg-3)]">{byUser ? t("userNoteSet") : t("userNote")}</div>
        </form>
      </div>

      {mismatch && (
        <Notice tone="bad" icon="alert">
          {t("codeMismatch")}
        </Notice>
      )}

      {error && (
        <Notice tone="bad" icon="alertCircle">
          {t("loadError")}: <span className="font-mono">{error}</span>
        </Notice>
      )}

      {unavailable && (
        <Notice tone="info" icon="alertCircle">
          {t("sampleUnavailable")}
        </Notice>
      )}

      {!data && !error && !unavailable && <div className="card p-6 text-[13px] text-[var(--fg-2)]">{t("unsupported")}</div>}

      {data && (
        <div className={cn("card overflow-hidden transition-opacity", loading && "opacity-60")}>
          <div className="hairline-b flex flex-wrap items-center justify-between gap-3 px-5 py-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11.5px] text-[var(--fg-3)]">
              <span className="text-[13.5px] font-semibold tracking-tight text-[var(--fg-0)]">{t("effectiveTitle")}</span>
              <span>{t("chars", { count: data.length })}</span>
              <span>{t("tokens", { count: Math.ceil(data.length / 3.7) })}</span>
              <span>{t("blocks", { count: data.blocks.length })}</span>
              <span title={data.prompt_code_hash}>{t("codeHash", { hash: data.prompt_code_hash.slice(0, 10) })}</span>
              <span>{t("generatedAt", { date: f.dateTime(parseBotDate(data.generated_at), { timeStyle: "medium" }) })}</span>
            </div>
            <Button size="xs" variant="ghost" icon="copy" onClick={() => void copy()}>
              {t("copy")}
            </Button>
          </div>
          <div className="divide-y divide-[var(--line)]">
            {data.blocks.map((b, i) => (
              <BlockCard key={`${b.key}-${i}`} block={b} onEdit={onEditSection} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function BlockCard({ block, onEdit }: { block: PromptBlock; onEdit: (key: string) => void }) {
  const t = useTranslations("PromptWorkspace");
  const empty = block.content.length === 0;
  // "section:<key>" edits that section; "whole_override" opens the whole-prompt editor.
  const target = block.key === "whole_override" ? block.key : block.key.startsWith("section:") ? block.key.slice(8) : null;

  return (
    <div className={cn("px-5 py-4", empty && "opacity-60")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] font-semibold tracking-tight">{block.title}</span>
          <code className="font-mono text-[11px] text-[var(--fg-3)]">{block.key}</code>
          <Badge tone={block.source === "override" ? "accent" : "neutral"}>{t(`source.${block.source}`)}</Badge>
          {block.stale_override && <Badge tone="warn">{t("staleOverride")}</Badge>}
          {empty && <span className="text-[11.5px] italic text-[var(--fg-3)]">{t("emptyBlock")}</span>}
        </div>
        {block.editable && target && (
          <Button size="xs" variant="ghost" icon="edit" onClick={() => onEdit(target)}>
            {t("editSection")}
          </Button>
        )}
      </div>
      {!empty && (
        <pre className="scroll mt-2 max-h-[320px] overflow-auto whitespace-pre-wrap break-words rounded-md bg-[#0b0e14] px-3 py-2 font-mono text-[12px] leading-[1.6] text-[#d6dbe6]">
          {block.content}
        </pre>
      )}
    </div>
  );
}
