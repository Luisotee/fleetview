"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

import { Icon } from "@/components/icon";
import { LanguageSwitcher } from "@/components/language-switcher";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/utils";

type TopBarUser = { name: string; email: string; role: string };

/**
 * App chrome: brand + breadcrumb + user menu (account, admin-only Members link,
 * and sign-out via Better Auth).
 */
export function TopBar({ user }: { user: TopBarUser }) {
  const pathname = usePathname();
  const inBot = pathname?.startsWith("/bots/");
  const t = useTranslations("TopBar");

  return (
    <header
      className={cn(
        "hairline-b flex shrink-0 items-center justify-between px-4 md:px-6",
        // Inside a bot page the mobile layout supplies its own compact app bar,
        // so the global brand bar is desktop-only there.
        inBot && "max-md:hidden",
      )}
      style={{ height: 58, background: "rgba(11,13,17,0.75)", backdropFilter: "blur(10px)" }}
    >
      <div className="flex min-w-0 items-center gap-3">
        <Link href="/" className="group flex shrink-0 items-center gap-2.5">
          <div
            className="flex h-7 w-7 items-center justify-center rounded-lg"
            style={{
              background: "linear-gradient(140deg, #5b8cff, #2a4ba8)",
              boxShadow: "inset 0 1px 0 rgba(255,255,255,0.2)",
            }}
          >
            <Icon name="logo" size={15} className="text-white" />
          </div>
          <div className="text-[14px] font-semibold tracking-tight transition-colors group-hover:text-white">
            FleetView
          </div>
        </Link>
        {inBot && (
          <>
            <Icon name="chevronRight" size={12} className="shrink-0 text-[var(--fg-3)]" />
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 truncate text-[13px] text-[var(--fg-2)] transition-colors hover:text-[var(--fg-0)]"
            >
              <Icon name="fleet" size={13} />
              {t("fleet")}
            </Link>
          </>
        )}
      </div>
      <div className="flex items-center gap-1">
        <LanguageSwitcher />
        <UserMenu user={user} />
      </div>
    </header>
  );
}

function UserMenu({ user }: { user: TopBarUser }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const t = useTranslations("TopBar");
  const router = useRouter();
  const [signingOut, startSignOut] = useTransition();

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const onSignOut = () => {
    startSignOut(async () => {
      await authClient.signOut();
      router.push("/login");
      router.refresh();
    });
  };

  const initials = user.name
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2.5 rounded-lg px-1.5 py-1 transition-colors hover:bg-[rgba(255,255,255,0.04)]"
      >
        <div
          className="flex h-7 w-7 items-center justify-center rounded-full text-[11.5px] font-semibold"
          style={{ background: "linear-gradient(140deg, #5b8cff, #2a4ba8)", color: "#fff" }}
        >
          {initials || "?"}
        </div>
        <div className="hidden text-left md:block">
          <div className="text-[12.5px] font-semibold leading-tight">{user.name}</div>
          <div className="text-[10.5px] capitalize leading-tight text-[var(--fg-3)]">{user.role}</div>
        </div>
        <Icon name="chevronDown" size={12} className="text-[var(--fg-3)]" />
      </button>
      {open && (
        <div className="card absolute right-0 top-full mt-2 overflow-hidden" style={{ minWidth: 230, zIndex: 50 }}>
          <div className="hairline-b px-3.5 py-2.5">
            <div className="text-[12.5px] font-semibold">{user.name}</div>
            <div className="font-mono text-[11px] text-[var(--fg-3)]">{user.email}</div>
          </div>
          <div className="p-1.5">
            {user.role === "admin" && (
              <Link
                href="/members"
                onClick={() => setOpen(false)}
                className="flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[12.5px] text-[var(--fg-1)] transition-colors hover:bg-[rgba(255,255,255,0.04)] hover:text-[var(--fg-0)]"
              >
                <Icon name="users" size={14} className="text-[var(--fg-3)]" />
                {t("members")}
              </Link>
            )}
            <button
              onClick={onSignOut}
              disabled={signingOut}
              className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-[12.5px] text-[var(--fg-1)] transition-colors hover:bg-[rgba(255,255,255,0.04)] hover:text-[var(--fg-0)] disabled:opacity-40"
            >
              <Icon name={signingOut ? "loader" : "power"} size={14} className={cn("text-[var(--fg-3)]", signingOut && "spin")} />
              {signingOut ? t("signingOut") : t("signOut")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
