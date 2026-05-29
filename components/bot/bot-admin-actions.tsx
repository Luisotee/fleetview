"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/button";
import { BotFormModal } from "@/components/fleet/bot-form-modal";
import { Modal } from "@/components/modal";
import { deleteBotAction } from "@/lib/actions/bots";
import type { Bot } from "@/lib/bots-shared";

export function BotAdminActions({ bot }: { bot: Bot }) {
  const router = useRouter();
  const [editOpen, setEditOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, startTransition] = useTransition();
  const t = useTranslations("BotDetail");
  const common = useTranslations("Common");
  const tErr = useTranslations("Errors");

  const onDelete = () => {
    startTransition(async () => {
      const res = await deleteBotAction(bot.id);
      if (res.ok) {
        toast.success(t("removedToast", { name: bot.name }));
        router.push("/");
      } else {
        toast.error(res.error ?? tErr("deleteFailed"));
        setConfirmDelete(false);
      }
    });
  };

  return (
    <>
      <div className="flex items-center gap-2">
        <Button size="xs" variant="ghost" icon="edit" onClick={() => setEditOpen(true)}>
          {t("editReKey")}
        </Button>
        <Button size="xs" variant="ghost" icon="trash" onClick={() => setConfirmDelete(true)}>
          {t("remove")}
        </Button>
      </div>

      <BotFormModal open={editOpen} onClose={() => setEditOpen(false)} bot={bot} />

      <Modal
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={t("removeBotTitle")}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)} disabled={pending}>
              {common("cancel")}
            </Button>
            <Button variant="danger" icon="trash" onClick={onDelete} disabled={pending}>
              {pending ? common("removing") : t("removeBot")}
            </Button>
          </>
        }
      >
        <div className="text-[13px] leading-relaxed text-[var(--fg-1)]">
          {t.rich("removeBotConfirm", {
            name: bot.name,
            strong: (chunks) => <strong className="text-[var(--fg-0)]">{chunks}</strong>,
          })}
        </div>
      </Modal>
    </>
  );
}
