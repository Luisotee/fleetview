"use client";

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

const CHANNEL_LABELS: Record<Channel, string> = {
  whatsapp: "WhatsApp (Baileys / QR pairing)",
  "whatsapp-cloud": "WhatsApp Cloud API",
  telegram: "Telegram",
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
      toast.success(isEdit ? "Bot updated" : "Bot connected — fetching health and config…");
      onClose();
    }
  }, [state.ok, isEdit, onClose]);

  const toggleChannel = (c: Channel) =>
    setChannels((cur) => (cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]));

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? "Edit bot" : "Connect a deployed bot"}
      width={560}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button variant="primary" icon="link" type="submit" form={formId} disabled={pending}>
            {pending ? "Saving…" : isEdit ? "Save changes" : "Connect"}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-[12.5px] leading-relaxed text-[var(--fg-2)]">
        FleetView reads health, conversations and config from a bot&apos;s admin endpoint — it does
        not deploy bots. Point it at a running deployment to bring it into this fleet.
      </p>

      <form id={formId} action={formAction} className="space-y-3.5">
        {isEdit && <input type="hidden" name="id" value={bot.id} />}
        {channels.map((c) => (
          <input key={c} type="hidden" name="channels" value={c} />
        ))}
        <input type="hidden" name="avatarColor" value={color} />

        <Field label="Bot display name">
          <input
            name="name"
            defaultValue={bot?.name}
            placeholder="e.g. Açaí Pricing Assistant"
            className="input w-full"
            required
          />
        </Field>

        <Field label="Base URL" hint="The deployment's root (admin paths are appended)">
          <input
            name="baseUrl"
            defaultValue={bot?.baseUrl}
            placeholder="https://acai-pricing.fly.dev"
            className="input w-full font-mono"
            required
          />
        </Field>

        <Field
          label="API key (X-API-Key)"
          hint={isEdit ? "Leave blank to keep the current key" : "Stored encrypted at rest"}
        >
          <input
            name="apiKey"
            type="password"
            placeholder={isEdit ? "•••••••••• (unchanged)" : "the bot's X-API-Key"}
            className="input w-full font-mono"
            autoComplete="off"
          />
        </Field>

        <div>
          <div className="mb-1.5 text-[12px] font-semibold">Channels</div>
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
                {CHANNEL_LABELS[c]}
              </label>
            ))}
          </div>
        </div>

        <div>
          <div className="mb-1.5 text-[12px] font-semibold">Accent</div>
          <div className="flex items-center gap-2">
            {SWATCHES.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setColor(s)}
                aria-label={`Accent ${s}`}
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

        <Field label="Description" hint="Optional">
          <input
            name="description"
            defaultValue={bot?.description ?? ""}
            placeholder="Short tagline shown on the bot card"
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
          <span>Credentials are encrypted at rest and never sent to the browser.</span>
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
