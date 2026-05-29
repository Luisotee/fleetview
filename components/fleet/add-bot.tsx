"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { BotFormModal } from "@/components/fleet/bot-form-modal";

export function ConnectBotButton() {
  const [open, setOpen] = useState(false);
  const t = useTranslations("Fleet");
  return (
    <>
      <Button icon="link" variant="primary" onClick={() => setOpen(true)}>
        {t("connectBot")}
      </Button>
      <BotFormModal open={open} onClose={() => setOpen(false)} />
    </>
  );
}

export function AddBotCard({ index = 0 }: { index?: number }) {
  const [open, setOpen] = useState(false);
  const t = useTranslations("Fleet");
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="card card-interactive fade-rise group relative overflow-hidden text-left"
        style={{ minHeight: 232, animationDelay: `${Math.min(index, 6) * 45}ms` }}
      >
        <div className="grid-bg absolute inset-0 opacity-50" />
        <div className="relative flex h-full flex-col items-center justify-center p-6 text-center">
          <div
            className="mb-3 rounded-xl p-3 transition-transform group-hover:scale-105"
            style={{ background: "rgba(91,140,255,0.08)", border: "1px dashed rgba(91,140,255,0.35)" }}
          >
            <Icon name="plus" size={20} className="text-[#a8c0ff]" />
          </div>
          <div className="text-[14px] font-semibold">{t("connectCardTitle")}</div>
          <div className="mt-1 max-w-[200px] text-[12px] text-[var(--fg-2)]">
            {t("connectCardHint")}
          </div>
        </div>
      </button>
      <BotFormModal open={open} onClose={() => setOpen(false)} />
    </>
  );
}
