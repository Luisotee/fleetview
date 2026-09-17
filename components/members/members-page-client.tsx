"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { Modal } from "@/components/modal";
import { AuthError, AuthField } from "@/components/auth/auth-card";
import { Badge, BotAvatar, EmptyState, SectionTitle } from "@/components/primitives";
import {
  changeMemberRoleAction,
  changeOwnPasswordAction,
  removeMemberAction,
  resetMemberPasswordAction,
  setMemberBotAccessAction,
} from "@/lib/actions/members";
import {
  createInviteAction,
  revokeInviteAction,
  type CreateInviteState,
} from "@/lib/actions/invites";

export type Member = {
  id: string;
  name: string;
  email: string;
  username: string | null;
  role: "admin" | "member";
  createdAt: string;
};

export type PendingInvite = {
  id: string;
  email: string;
  role: "admin" | "member";
  /** Whole days until expiry, computed server-side (0 = expires today). */
  daysLeft: number;
};

/** Minimal, client-safe bot identity for the access pickers (no URL, no key). */
export type AssignableBot = {
  id: string;
  name: string;
  avatarColor: string;
};

export function MembersPageClient({
  currentUserId,
  isAdmin,
  members,
  invites,
  bots,
  botAccess,
}: {
  currentUserId: string;
  /** Members get a read-only list; only their own row has an action. */
  isAdmin: boolean;
  members: Member[];
  invites: PendingInvite[];
  /** Admin-only (empty for members): every bot, for the access pickers. */
  bots: AssignableBot[];
  /** Admin-only (empty for members): userId → granted bot ids. */
  botAccess: Record<string, string[]>;
}) {
  const t = useTranslations("Members");
  const tErr = useTranslations("Errors");
  const router = useRouter();

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteKey, setInviteKey] = useState(0);
  const [changePwOpen, setChangePwOpen] = useState(false);
  const [changePwKey, setChangePwKey] = useState(0);
  const [resetTarget, setResetTarget] = useState<Member | null>(null);
  const [removeTarget, setRemoveTarget] = useState<Member | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<PendingInvite | null>(null);
  const [accessTarget, setAccessTarget] = useState<Member | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  function openInvite() {
    setInviteKey((k) => k + 1); // remount the modal so its action state is fresh
    setInviteOpen(true);
  }

  function openChangePassword() {
    setChangePwKey((k) => k + 1); // remount so the fields start empty
    setChangePwOpen(true);
  }

  function changeRole(member: Member, role: "admin" | "member") {
    setBusyId(member.id);
    startTransition(async () => {
      const res = await changeMemberRoleAction(member.id, role);
      setBusyId(null);
      if (res.ok) {
        toast.success(t("roleChangedToast"));
        router.refresh();
      } else {
        toast.error(res.error ?? tErr("actionFailed"));
      }
    });
  }

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-6 md:px-6 md:py-8">
      <SectionTitle
        eyebrow={t("eyebrow")}
        right={
          isAdmin ? (
            <Button variant="primary" icon="plus" onClick={openInvite}>
              {t("inviteButton")}
            </Button>
          ) : undefined
        }
      >
        {t("title")}
      </SectionTitle>
      <p className="-mt-2 mb-5 text-[12.5px] text-[var(--fg-2)]">
        {isAdmin ? t("subtitle") : t("memberSubtitle")}
      </p>

      {/* Members */}
      <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-3)]">
        {t("membersTitle")}
      </div>
      <div className="card divide-y divide-[var(--line)] overflow-hidden">
        {members.map((m) => {
          const isSelf = m.id === currentUserId;
          const busy = busyId === m.id;
          const canManage = isAdmin && !isSelf;
          return (
            <div key={m.id} className="flex items-center gap-3 px-4 py-3">
              <BotAvatar name={m.name} color="#5b8cff" size={34} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-[13px] font-semibold text-[var(--fg-0)]">
                    {m.name}
                  </span>
                  {isSelf && (
                    <span className="text-[10.5px] font-medium uppercase tracking-wider text-[var(--fg-3)]">
                      {t("you")}
                    </span>
                  )}
                </div>
                <div className="truncate text-[11.5px] text-[var(--fg-3)]">
                  {m.username ? `@${m.username} · ` : ""}
                  {m.email}
                </div>
              </div>
              <Badge tone={m.role === "admin" ? "accent" : "neutral"}>
                {m.role === "admin" ? t("roleAdmin") : t("roleMember")}
              </Badge>
              {isAdmin &&
                (m.role === "admin" ? (
                  <Badge tone="neutral">{t("allBots")}</Badge>
                ) : (
                  <Button
                    size="xs"
                    variant="secondary"
                    icon="fleet"
                    onClick={() => setAccessTarget(m)}
                    disabled={busy}
                  >
                    {t("botAccessButton", { count: (botAccess[m.id] ?? []).length })}
                  </Button>
                ))}
              <div className="flex items-center gap-1">
                {canManage &&
                  (m.role === "admin" ? (
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => changeRole(m, "member")}
                      disabled={busy}
                    >
                      {t("makeMember")}
                    </Button>
                  ) : (
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => changeRole(m, "admin")}
                      disabled={busy}
                    >
                      {t("makeAdmin")}
                    </Button>
                  ))}
                {isSelf ? (
                  <Button size="xs" variant="ghost" icon="key" onClick={openChangePassword}>
                    {t("changePassword")}
                  </Button>
                ) : (
                  canManage && (
                    <Button
                      size="xs"
                      variant="ghost"
                      icon="key"
                      onClick={() => setResetTarget(m)}
                      disabled={busy}
                    >
                      {t("resetPassword")}
                    </Button>
                  )
                )}
                {canManage && (
                  <Button
                    size="xs"
                    variant="ghost"
                    icon="trash"
                    onClick={() => setRemoveTarget(m)}
                    disabled={busy}
                  >
                    {t("remove")}
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Pending invites (admin-only; the page doesn't load them for members) */}
      {isAdmin && (
        <>
          <div className="mb-2 mt-7 text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-3)]">
            {t("pendingTitle")}
          </div>
          {invites.length === 0 ? (
            <div className="card">
              <EmptyState icon="send" title={t("noPending")} />
            </div>
          ) : (
            <div className="card divide-y divide-[var(--line)] overflow-hidden">
              {invites.map((inv) => (
                <InviteRow
                  key={inv.id}
                  invite={inv}
                  busy={busyId === inv.id}
                  onRevoke={() => setRevokeTarget(inv)}
                />
              ))}
            </div>
          )}
        </>
      )}

      <InviteModal
        key={inviteKey}
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        onCreated={() => router.refresh()}
        bots={bots}
      />
      <BotAccessModal
        key={accessTarget?.id ?? "none"}
        member={accessTarget}
        bots={bots}
        initial={accessTarget ? (botAccess[accessTarget.id] ?? []) : []}
        onClose={() => setAccessTarget(null)}
        onSaved={() => router.refresh()}
      />
      <ResetPasswordModal
        member={resetTarget}
        onClose={() => setResetTarget(null)}
      />
      <ChangePasswordModal
        key={changePwKey}
        open={changePwOpen}
        onClose={() => setChangePwOpen(false)}
      />
      <RemoveMemberModal
        member={removeTarget}
        onClose={() => setRemoveTarget(null)}
        onRemoved={() => router.refresh()}
      />
      <RevokeInviteModal
        invite={revokeTarget}
        busy={busyId === revokeTarget?.id}
        onClose={() => setRevokeTarget(null)}
        setBusyId={setBusyId}
        onRevoked={() => router.refresh()}
      />
    </div>
  );
}

function InviteRow({
  invite,
  busy,
  onRevoke,
}: {
  invite: PendingInvite;
  busy: boolean;
  onRevoke: () => void;
}) {
  const t = useTranslations("Members");
  const expiresLabel =
    invite.daysLeft <= 0 ? t("expiresToday") : t("expiresIn", { days: invite.daysLeft });

  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <div
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--fg-2)]"
        style={{ background: "rgba(255,255,255,0.04)", border: "1px solid var(--line)" }}
      >
        <Icon name="send" size={15} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-medium text-[var(--fg-0)]">{invite.email}</div>
        <div className="text-[11.5px] text-[var(--fg-3)]">{expiresLabel}</div>
      </div>
      <Badge tone={invite.role === "admin" ? "accent" : "neutral"}>
        {invite.role === "admin" ? t("roleAdmin") : t("roleMember")}
      </Badge>
      <Button size="xs" variant="ghost" icon="x" onClick={onRevoke} disabled={busy}>
        {t("revoke")}
      </Button>
    </div>
  );
}

const INVITE_INITIAL: CreateInviteState = { ok: false };

/** Checklist of bots, shared by the invite modal and the per-member access modal. */
function BotChecklist({
  bots,
  selected,
  onChange,
}: {
  bots: AssignableBot[];
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  const t = useTranslations("Members");
  if (bots.length === 0) {
    return <div className="text-[12.5px] text-[var(--fg-3)]">{t("noBotsToAssign")}</div>;
  }
  const toggle = (id: string) =>
    onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  return (
    <div>
      <div className="mb-1.5 flex items-center gap-3 text-[11.5px]">
        <button
          type="button"
          className="text-[var(--fg-2)] hover:text-[var(--fg-0)]"
          onClick={() => onChange(bots.map((b) => b.id))}
        >
          {t("selectAll")}
        </button>
        <button
          type="button"
          className="text-[var(--fg-2)] hover:text-[var(--fg-0)]"
          onClick={() => onChange([])}
        >
          {t("selectNone")}
        </button>
      </div>
      <div className="scroll max-h-64 space-y-0.5 overflow-y-auto">
        {bots.map((b) => (
          <label
            key={b.id}
            className="flex cursor-pointer items-center gap-2.5 rounded-md px-1.5 py-1.5 text-[12.5px] text-[var(--fg-1)] hover:bg-[rgba(255,255,255,0.03)]"
          >
            <input
              type="checkbox"
              checked={selected.includes(b.id)}
              onChange={() => toggle(b.id)}
              className="h-3.5 w-3.5 accent-[var(--acc)]"
            />
            <BotAvatar name={b.name} color={b.avatarColor} size={20} />
            <span className="truncate">{b.name}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

function BotAccessModal({
  member,
  bots,
  initial,
  onClose,
  onSaved,
}: {
  member: Member | null;
  bots: AssignableBot[];
  initial: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations("Members");
  const common = useTranslations("Common");
  const tErr = useTranslations("Errors");
  // Remounted per member (keyed by id in the parent), so this seeds fresh each open.
  const [selected, setSelected] = useState<string[]>(initial);
  const [pending, start] = useTransition();

  function submit() {
    if (!member) return;
    start(async () => {
      const res = await setMemberBotAccessAction(member.id, selected);
      if (res.ok) {
        toast.success(t("botAccessSavedToast"));
        onClose();
        onSaved();
      } else {
        toast.error(res.error ?? tErr("actionFailed"));
      }
    });
  }

  return (
    <Modal
      open={!!member}
      onClose={onClose}
      title={t("botAccessTitle", { name: member?.name ?? "" })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            {common("cancel")}
          </Button>
          <Button variant="primary" icon="check" onClick={submit} loading={pending}>
            {pending ? common("saving") : t("saveAccess")}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-[12.5px] leading-relaxed text-[var(--fg-2)]">{t("botAccessHint")}</p>
      <BotChecklist bots={bots} selected={selected} onChange={setSelected} />
    </Modal>
  );
}

function InviteModal({
  open,
  onClose,
  onCreated,
  bots,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
  bots: AssignableBot[];
}) {
  const t = useTranslations("Members");
  const common = useTranslations("Common");
  const [state, formAction, pending] = useActionState(createInviteAction, INVITE_INITIAL);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"admin" | "member">("member");
  const [botIds, setBotIds] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);

  const link =
    state.ok && state.token && typeof window !== "undefined"
      ? `${window.location.origin}/invite/${state.token}`
      : "";

  async function copy() {
    if (!link) return;
    await navigator.clipboard.writeText(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  // Success view: the link is ready to copy.
  if (state.ok && state.token) {
    return (
      <Modal
        open={open}
        onClose={onClose}
        title={t("linkReadyTitle")}
        footer={
          <Button
            variant="primary"
            onClick={() => {
              onCreated(); // refresh the parent so the new pending invite shows
              onClose();
            }}
          >
            {t("done")}
          </Button>
        }
      >
        <p className="mb-3 text-[12.5px] leading-relaxed text-[var(--fg-2)]">
          {t("linkReadyHint", { email })}
        </p>
        <div className="flex items-center gap-2">
          <input className="input w-full font-mono text-[12px]" value={link} readOnly />
          <Button variant="secondary" icon={copied ? "check" : "copy"} onClick={copy}>
            {copied ? t("copied") : t("copyLink")}
          </Button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("inviteTitle")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            {common("cancel")}
          </Button>
          <Button variant="primary" icon="link" type="submit" form="invite-form" loading={pending}>
            {pending ? t("creating") : t("createLink")}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-[12.5px] leading-relaxed text-[var(--fg-2)]">{t("inviteIntro")}</p>
      <form id="invite-form" action={formAction} className="space-y-3.5">
        <AuthField label={t("emailLabel")}>
          <input
            name="email"
            type="email"
            className="input w-full"
            placeholder={t("emailPlaceholder")}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </AuthField>
        <AuthField label={t("roleLabel")}>
          <div className="flex gap-2">
            {(["member", "admin"] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRole(r)}
                className="flex-1 rounded-md px-3 py-2 text-[12.5px] font-medium transition-colors"
                style={{
                  background: role === r ? "rgba(91,140,255,0.12)" : "rgba(255,255,255,0.03)",
                  border: `1px solid ${role === r ? "rgba(91,140,255,0.4)" : "var(--line)"}`,
                  color: role === r ? "#a8c0ff" : "var(--fg-2)",
                }}
              >
                {r === "admin" ? t("roleAdmin") : t("roleMember")}
              </button>
            ))}
          </div>
          <input type="hidden" name="role" value={role} />
        </AuthField>
        {role === "member" && (
          <AuthField label={t("botAccessLabel")}>
            <BotChecklist bots={bots} selected={botIds} onChange={setBotIds} />
            {botIds.map((id) => (
              <input key={id} type="hidden" name="botIds" value={id} />
            ))}
          </AuthField>
        )}
        {state.error && <AuthError message={state.error} />}
      </form>
    </Modal>
  );
}

function ResetPasswordModal({ member, onClose }: { member: Member | null; onClose: () => void }) {
  const t = useTranslations("Members");
  const common = useTranslations("Common");
  const tErr = useTranslations("Errors");
  const [password, setPassword] = useState("");
  const [pending, start] = useTransition();

  // Reset the field whenever the target member changes. Normalise both sides to
  // null so the comparison converges when the modal is closed (member?.id is
  // `undefined` then, which must not read as "changed" on every render).
  const currentId = member?.id ?? null;
  const [prevId, setPrevId] = useState<string | null>(currentId);
  if (currentId !== prevId) {
    setPrevId(currentId);
    setPassword("");
  }

  function submit() {
    if (!member) return;
    start(async () => {
      const res = await resetMemberPasswordAction(member.id, password);
      if (res.ok) {
        toast.success(t("passwordResetToast"));
        onClose();
      } else {
        toast.error(res.error ?? tErr("actionFailed"));
      }
    });
  }

  return (
    <Modal
      open={!!member}
      onClose={onClose}
      title={t("resetPasswordTitle")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            {common("cancel")}
          </Button>
          <Button
            variant="primary"
            icon="key"
            onClick={submit}
            loading={pending}
            disabled={password.length < 8}
          >
            {t("setPassword")}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-[12.5px] leading-relaxed text-[var(--fg-2)]">
        {t("resetPasswordHint", { name: member?.name ?? "" })}
      </p>
      <AuthField label={t("newPasswordLabel")}>
        <input
          type="password"
          className="input w-full"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
          minLength={8}
        />
      </AuthField>
    </Modal>
  );
}

/** Self-service password change — any role, requires the current password. */
function ChangePasswordModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTranslations("Members");
  const common = useTranslations("Common");
  const tErr = useTranslations("Errors");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pending, start] = useTransition();

  const mismatch = confirmPassword.length > 0 && confirmPassword !== newPassword;
  const valid =
    currentPassword.length > 0 && newPassword.length >= 8 && confirmPassword === newPassword;

  function submit() {
    if (!valid) return;
    start(async () => {
      const res = await changeOwnPasswordAction(currentPassword, newPassword);
      if (res.ok) {
        toast.success(t("passwordChangedToast"));
        onClose();
      } else {
        toast.error(res.error ?? tErr("actionFailed"));
      }
    });
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("changePasswordTitle")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            {common("cancel")}
          </Button>
          <Button
            variant="primary"
            icon="key"
            type="submit"
            form="change-password-form"
            loading={pending}
            disabled={!valid}
          >
            {t("changePassword")}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-[12.5px] leading-relaxed text-[var(--fg-2)]">
        {t("changePasswordHint")}
      </p>
      <form
        id="change-password-form"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="space-y-3.5"
      >
        <AuthField label={t("currentPasswordLabel")}>
          <input
            type="password"
            className="input w-full"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
        </AuthField>
        <AuthField label={t("newPasswordLabel")}>
          <input
            type="password"
            className="input w-full"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            autoComplete="new-password"
            minLength={8}
            required
          />
        </AuthField>
        <AuthField label={t("confirmPasswordLabel")}>
          <input
            type="password"
            className="input w-full"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            autoComplete="new-password"
            required
          />
        </AuthField>
        {mismatch && <AuthError message={tErr("passwordsDontMatch")} />}
      </form>
    </Modal>
  );
}

function RemoveMemberModal({
  member,
  onClose,
  onRemoved,
}: {
  member: Member | null;
  onClose: () => void;
  onRemoved: () => void;
}) {
  const t = useTranslations("Members");
  const common = useTranslations("Common");
  const tErr = useTranslations("Errors");
  const [pending, start] = useTransition();

  function submit() {
    if (!member) return;
    start(async () => {
      const res = await removeMemberAction(member.id);
      if (res.ok) {
        toast.success(t("removedToast"));
        onClose();
        onRemoved();
      } else {
        toast.error(res.error ?? tErr("actionFailed"));
      }
    });
  }

  return (
    <Modal
      open={!!member}
      onClose={onClose}
      title={t("removeTitle")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            {common("cancel")}
          </Button>
          <Button variant="danger" icon="trash" onClick={submit} loading={pending}>
            {pending ? common("removing") : t("remove")}
          </Button>
        </>
      }
    >
      <div className="text-[13px] leading-relaxed text-[var(--fg-1)]">
        {t.rich("removeConfirm", {
          name: member?.name ?? "",
          strong: (chunks) => <strong className="text-[var(--fg-0)]">{chunks}</strong>,
        })}
      </div>
    </Modal>
  );
}

function RevokeInviteModal({
  invite,
  busy,
  onClose,
  setBusyId,
  onRevoked,
}: {
  invite: PendingInvite | null;
  busy: boolean;
  onClose: () => void;
  setBusyId: (id: string | null) => void;
  onRevoked: () => void;
}) {
  const t = useTranslations("Members");
  const common = useTranslations("Common");
  const tErr = useTranslations("Errors");
  const [pending, start] = useTransition();

  function submit() {
    if (!invite) return;
    setBusyId(invite.id);
    start(async () => {
      const res = await revokeInviteAction(invite.id);
      setBusyId(null);
      if (res.ok) {
        toast.success(t("inviteRevokedToast"));
        onClose();
        onRevoked();
      } else {
        toast.error(res.error ?? tErr("actionFailed"));
      }
    });
  }

  return (
    <Modal
      open={!!invite}
      onClose={onClose}
      title={t("revokeTitle")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending || busy}>
            {common("cancel")}
          </Button>
          <Button variant="danger" icon="x" onClick={submit} loading={pending || busy}>
            {t("revoke")}
          </Button>
        </>
      }
    >
      <div className="text-[13px] leading-relaxed text-[var(--fg-1)]">
        {t.rich("revokeConfirm", {
          email: invite?.email ?? "",
          strong: (chunks) => <strong className="text-[var(--fg-0)]">{chunks}</strong>,
        })}
      </div>
    </Modal>
  );
}
