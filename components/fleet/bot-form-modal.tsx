"use client";

import { useTranslations } from "next-intl";
import { useActionState, useEffect, useId, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { Modal } from "@/components/modal";
import { CHANNELS, type Bot, type Channel } from "@/lib/bots-shared";
import {
  createBotAction,
  updateBotAction,
  type ActionState,
} from "@/lib/actions/bots";

const CHANNEL_LABEL_KEYS: Record<Channel, "channelWhatsapp" | "channelWhatsappCloud" | "channelTelegram"> = {
  whatsapp: "channelWhatsapp",
  "whatsapp-cloud": "channelWhatsappCloud",
  telegram: "channelTelegram",
};

const SWATCHES = ["#5b8cff", "#22c08a", "#c08a4a", "#b06bff", "#ef6b6b", "#60a5fa"];

const INITIAL: ActionState = { ok: false };

export function BotFormModal({
  open,
  onClose,
  bot,
}: {
  open: boolean;
  onClose: () => void;
  bot?: Bot;
}) {
  const isEdit = !!bot;
  const action = isEdit ? updateBotAction : createBotAction;
  const [state, formAction, pending] = useActionState(action, INITIAL);
  const formId = useId();
  const t = useTranslations("BotForm");
  const common = useTranslations("Common");

  const [channels, setChannels] = useState<Channel[]>(bot?.channels ?? ["whatsapp"]);
  const [color, setColor] = useState(bot?.avatarColor ?? "#5b8cff");

  // Reset local state whenever the modal (re)opens — adjusting state during render
  // (React's recommended alternative to a prop-sync effect).
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setChannels(bot?.channels ?? ["whatsapp"]);
      setColor(bot?.avatarColor ?? "#5b8cff");
    }
  }

  useEffect(() => {
    if (state.ok) {
      toast.success(isEdit ? t("toastUpdated") : t("toastConnected"));
      onClose();
    }
  }, [state.ok, isEdit, onClose, t]);

  const toggleChannel = (c: Channel) =>
    setChannels((cur) => (cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]));

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? t("editTitle") : t("createTitle")}
      width={560}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            {common("cancel")}
          </Button>
          <Button variant="primary" icon="link" type="submit" form={formId} loading={pending}>
            {pending ? common("saving") : isEdit ? t("saveChanges") : t("connect")}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-[12.5px] leading-relaxed text-[var(--fg-2)]">{t("intro")}</p>

      <form id={formId} action={formAction} className="space-y-3.5">
        {isEdit && <input type="hidden" name="id" value={bot.id} />}
        {channels.map((c) => (
          <input key={c} type="hidden" name="channels" value={c} />
        ))}
        <input type="hidden" name="avatarColor" value={color} />

        <Field label={t("nameLabel")}>
          <input
            name="name"
            defaultValue={bot?.name}
            placeholder={t("namePlaceholder")}
            className="input w-full"
            required
          />
        </Field>

        <Field label={t("baseUrlLabel")} hint={t("baseUrlHint")}>
          <input
            name="baseUrl"
            defaultValue={bot?.baseUrl}
            placeholder={t("baseUrlPlaceholder")}
            className="input w-full font-mono"
            required
          />
        </Field>

        <Field
          label={t("apiKeyLabel")}
          hint={isEdit ? t("apiKeyHintEdit") : t("apiKeyHintNew")}
        >
          <input
            name="apiKey"
            type="password"
            placeholder={isEdit ? t("apiKeyPlaceholderEdit") : t("apiKeyPlaceholderNew")}
            className="input w-full font-mono"
            autoComplete="off"
          />
        </Field>

        <div>
          <div className="mb-1.5 text-[12px] font-semibold">{t("channelsLabel")}</div>
          <div className="space-y-1.5">
            {CHANNELS.map((c) => (
              <label
                key={c}
                className="flex cursor-pointer items-center gap-2.5 text-[12.5px] text-[var(--fg-1)]"
              >
                <input
                  type="checkbox"
                  checked={channels.includes(c)}
                  onChange={() => toggleChannel(c)}
                  className="h-3.5 w-3.5 accent-[var(--acc)]"
                />
                {t(CHANNEL_LABEL_KEYS[c])}
              </label>
            ))}
          </div>
        </div>

        <div>
          <div className="mb-1.5 text-[12px] font-semibold">{t("accentLabel")}</div>
          <div className="flex items-center gap-2">
            {SWATCHES.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setColor(s)}
                aria-label={t("accentSwatchAria", { color: s })}
                className="h-6 w-6 rounded-md transition-transform hover:scale-110"
                style={{
                  background: s,
                  outline: color === s ? "2px solid var(--fg-0)" : "1px solid var(--line-2)",
                  outlineOffset: 1,
                }}
              />
            ))}
          </div>
        </div>

        <Field label={t("descriptionLabel")} hint={t("descriptionHint")}>
          <input
            name="description"
            defaultValue={bot?.description ?? ""}
            placeholder={t("descriptionPlaceholder")}
            className="input w-full"
          />
        </Field>

        {state.error && (
          <div
            className="flex items-start gap-2 rounded-md p-2.5 text-[12px]"
            style={{ background: "rgba(239,107,107,0.08)", border: "1px solid rgba(239,107,107,0.25)", color: "#fca5a5" }}
          >
            <Icon name="alertCircle" size={14} className="mt-0.5 shrink-0" />
            {state.error}
          </div>
        )}

        <div
          className="flex items-start gap-2 rounded-md p-3 text-[12px] text-[var(--fg-2)]"
          style={{ background: "rgba(91,140,255,0.04)", border: "1px solid rgba(91,140,255,0.16)" }}
        >
          <Icon name="shield" size={14} className="mt-0.5 shrink-0 text-[#a8c0ff]" />
          <span>{t("securityNote")}</span>
        </div>
      </form>
    </Modal>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between">
        <div className="text-[12px] font-semibold">{label}</div>
        {hint && <div className="text-[11px] text-[var(--fg-3)]">{hint}</div>}
      </div>
      {children}
    </div>
  );
}
