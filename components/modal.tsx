"use client";

import { Dialog } from "@base-ui/react/dialog";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { Icon } from "@/components/icon";

/**
 * Accessible modal (focus trap, scroll lock, Esc-to-close via Base UI) styled to
 * the FleetView design: card surface, hairline header with title + close, body,
 * optional footer.
 */
export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  width = 480,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
}) {
  const common = useTranslations("Common");
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop
          className="fixed inset-0 z-[80] data-[open]:animate-in data-[closed]:animate-out data-[open]:fade-in-0 data-[closed]:fade-out-0"
          style={{ background: "rgba(4,5,7,0.65)", backdropFilter: "blur(4px)" }}
        />
        <Dialog.Popup
          className="card fixed top-1/2 left-1/2 z-[81] -translate-x-1/2 -translate-y-1/2 overflow-hidden outline-none data-[open]:animate-in data-[closed]:animate-out data-[open]:zoom-in-95 data-[closed]:zoom-out-95 data-[open]:fade-in-0 data-[closed]:fade-out-0"
          style={{ width: "calc(100vw - 2rem)", maxWidth: width }}
        >
          <div className="hairline-b flex items-center justify-between px-5 py-3">
            <Dialog.Title className="text-[14px] font-semibold tracking-tight">{title}</Dialog.Title>
            <Dialog.Close
              aria-label={common("close")}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--fg-1)] transition-colors hover:bg-[rgba(255,255,255,0.04)] hover:text-[var(--fg-0)]"
            >
              <Icon name="x" size={16} />
            </Dialog.Close>
          </div>
          <div className="p-5">{children}</div>
          {footer && (
            <div className="hairline-t flex items-center justify-end gap-2 bg-[var(--bg-2)]/40 px-5 py-3">
              {footer}
            </div>
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
