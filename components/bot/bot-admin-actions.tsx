"use client";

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

  const onDelete = () => {
    startTransition(async () => {
      const res = await deleteBotAction(bot.id);
      if (res.ok) {
        toast.success(`Removed "${bot.name}"`);
        router.push("/");
      } else {
        toast.error(res.error ?? "Failed to delete bot");
        setConfirmDelete(false);
      }
    });
  };

  return (
    <>
      <div className="flex items-center gap-2">
        <Button size="xs" variant="ghost" icon="edit" onClick={() => setEditOpen(true)}>
          Edit / re-key
        </Button>
        <Button size="xs" variant="ghost" icon="trash" onClick={() => setConfirmDelete(true)}>
          Remove
        </Button>
      </div>

      <BotFormModal open={editOpen} onClose={() => setEditOpen(false)} bot={bot} />

      <Modal
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Remove bot from fleet"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)} disabled={pending}>
              Cancel
            </Button>
            <Button variant="danger" icon="trash" onClick={onDelete} disabled={pending}>
              {pending ? "Removing…" : "Remove bot"}
            </Button>
          </>
        }
      >
        <div className="text-[13px] leading-relaxed text-[var(--fg-1)]">
          Remove <strong className="text-[var(--fg-0)]">{bot.name}</strong> from FleetView? This only
          deletes the registry entry and its encrypted key here — the bot deployment itself is not
          affected.
        </div>
      </Modal>
    </>
  );
}
