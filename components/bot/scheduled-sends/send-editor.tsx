"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";

import { Segmented } from "@/components/bot/controls";
import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { Modal } from "@/components/modal";
import { createScheduledSendAction, updateScheduledSendAction } from "@/lib/actions/scheduled-sends";
import {
  SCHEDULED_SEND_LIMITS,
  type BroadcastPlatform,
  type BroadcastPlatformsResponse,
  type ScheduledSend,
  type ScheduledSendAudience,
  type ScheduledSendScheduleKind,
} from "@/lib/bot-api/schemas";
import {
  WEEKDAYS,
  emptyForm,
  formError,
  changedFields,
  formFromSend,
  inputFromForm,
  parseChatJids,
  weekdayDate,
  type ScheduledSendForm,
} from "@/lib/scheduled-sends-shared";
import { cn, newUuid } from "@/lib/utils";

const KINDS: ScheduledSendScheduleKind[] = ["once", "daily", "weekly", "monthly"];
const AUDIENCES: ScheduledSendAudience[] = ["private", "groups", "all", "chats"];

/**
 * Create or edit a scheduled send. A create carries a client-minted idempotency key tied to
 * the composed form, so a timed-out save retried with the same form can't create two sends.
 */
export function SendEditor({
  botId,
  send,
  timeZone,
  botTimeZone,
  regions,
  regionFilter,
  platforms,
  onClose,
  onSaved,
  onPreview,
}: {
  botId: string;
  /** null = a new send. */
  send: ScheduledSend | null;
  /** The zone the saved schedule is read in (the send's own, or the bot's for a new one). */
  timeZone: string;
  /** The bot's current zone: a changed schedule is compiled in it (the bot moves the send there). */
  botTimeZone: string;
  /** Canonical region names from the bot; empty = free text. */
  regions: string[];
  /** False: the bot refuses region filters, so the field is hidden. */
  regionFilter: boolean;
  platforms: BroadcastPlatformsResponse["platforms"];
  onClose: () => void;
  onSaved: (send: ScheduledSend, created: boolean) => void;
  onPreview: (form: ScheduledSendForm) => void;
}) {
  const t = useTranslations("ScheduledSends");
  const tErr = useTranslations("Errors");
  const f = useFormatter();
  const [form, setForm] = useState<ScheduledSendForm>(() => (send ? formFromSend(send) : emptyForm()));
  const [paused, setPaused] = useState(false);
  const [regionDraft, setRegionDraft] = useState("");
  const [sendKey, setSendKey] = useState<{ sig: string; key: string } | null>(null);
  const [saving, startSave] = useTransition();

  const set = <K extends keyof ScheduledSendForm>(key: K, value: ScheduledSendForm[K]) =>
    setForm((cur) => ({ ...cur, [key]: value }));

  const invalid = formError(form);
  const initial = useMemo(() => (send ? inputFromForm(formFromSend(send)) : null), [send]);
  const changed = initial ? changedFields(initial, inputFromForm(form)) : null;
  const zone = changed?.includes("schedule") ? botTimeZone : timeZone;
  const max = form.contentType === "prompt" ? SCHEDULED_SEND_LIMITS.prompt : SCHEDULED_SEND_LIMITS.text;
  const chatCount = form.audience === "chats" ? parseChatJids(form.chatJids).length : 0;

  const addRegion = (value: string) => {
    const v = value.trim();
    if (v && !form.regions.includes(v)) set("regions", [...form.regions, v]);
    setRegionDraft("");
  };

  const save = () => {
    const fields = inputFromForm(form);
    startSave(async () => {
      try {
        if (send) {
          const res = await updateScheduledSendAction(botId, send.id, { fields, changed: changed ?? [] });
          if (!res.ok) return void toast.error(res.error);
          onSaved(res.send, false);
          return;
        }
        const sig = JSON.stringify({ fields, paused });
        const key = sendKey?.sig === sig ? sendKey.key : newUuid();
        setSendKey({ sig, key });
        const input = { fields, paused, idempotencyKey: key };
        let res = await createScheduledSendAction(botId, input);
        // We stopped waiting: re-sending the SAME key either replays the send or creates it once.
        if (!res.ok && res.unknown) res = await createScheduledSendAction(botId, input);
        if (!res.ok) return void toast.error(res.unknown ? t("saveTimedOut") : res.error);
        setSendKey(null);
        onSaved(res.send, true);
      } catch {
        toast.error(tErr("actionFailed"));
      }
    });
  };

  return (
    <Modal
      open
      onClose={() => !saving && onClose()}
      title={send ? t("editTitle", { number: send.number }) : t("newTitle")}
      width={720}
      footer={
        <>
          <span className="mr-auto text-[11.5px] text-amber-300/90">{invalid ? tErr(invalid as "invalidInput") : ""}</span>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            {t("cancel")}
          </Button>
          <Button variant="secondary" icon="eye" onClick={() => onPreview(form)} disabled={!!invalid || saving}>
            {t("preview")}
          </Button>
          <Button variant="primary" icon="save" onClick={save} loading={saving} disabled={!!invalid}>
            {send ? t("saveChanges") : t("create")}
          </Button>
        </>
      }
    >
      <div className="space-y-5 text-[13px]">
        <Field label={t("nameLabel")}>
          <input
            className="input w-full"
            value={form.name}
            maxLength={SCHEDULED_SEND_LIMITS.name}
            placeholder={t("namePlaceholder")}
            onChange={(e) => set("name", e.target.value)}
          />
        </Field>

        <div>
          <Segmented
            label={t("contentTypeLabel")}
            options={(["text", "prompt"] as const).map((v) => ({ value: v, label: t(`contentType.${v}`) }))}
            value={form.contentType}
            onChange={(v) => set("contentType", v)}
          />
          <textarea
            value={form.content}
            onChange={(e) => set("content", e.target.value)}
            maxLength={max}
            placeholder={form.contentType === "prompt" ? t("promptPlaceholder") : t("textPlaceholder")}
            className="input mt-2 min-h-[140px] w-full resize-y py-2 leading-relaxed"
          />
          <div className="mt-1 flex flex-wrap justify-between gap-2 text-[11.5px] text-[var(--fg-3)]">
            <span>{form.contentType === "prompt" ? t("promptHint") : t("textHint")}</span>
            <span className={cn("font-mono tabular-nums", form.content.length > max && "text-rose-300")}>
              {f.number(form.content.length)} / {f.number(max)}
            </span>
          </div>
        </div>

        <div>
          <Segmented
            label={t("scheduleLabel", { zone })}
            options={KINDS.map((k) => ({ value: k, label: t(`kind.${k}`) }))}
            value={form.kind}
            onChange={(k) => set("kind", k)}
          />
          <div className="mt-3 flex flex-wrap items-end gap-4">
            {form.kind === "once" && (
              <Field label={t("dateLabel")}>
                <input type="date" className="input" value={form.date} onChange={(e) => set("date", e.target.value)} />
              </Field>
            )}
            <Field label={t("timeLabel")}>
              <input type="time" className="input" value={form.time} onChange={(e) => set("time", e.target.value)} />
            </Field>
            {form.kind === "monthly" && (
              <Field label={t("dayLabel")}>
                <select
                  className="input cursor-pointer pr-8"
                  value={form.dayOfMonth}
                  onChange={(e) => set("dayOfMonth", Number(e.target.value))}
                >
                  {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </Field>
            )}
          </div>
          {form.kind === "weekly" && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {WEEKDAYS.map((d) => {
                const on = form.weekdays.includes(d);
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={on}
                    onClick={() => set("weekdays", on ? form.weekdays.filter((x) => x !== d) : [...form.weekdays, d])}
                    className={cn(
                      "rounded-md border px-2.5 py-1 text-[12px] capitalize transition-colors",
                      on
                        ? "border-[rgba(91,140,255,0.30)] bg-[rgba(91,140,255,0.12)] text-[#a8c0ff]"
                        : "border-[var(--line)] text-[var(--fg-2)] hover:text-[var(--fg-0)]",
                    )}
                  >
                    {f.dateTime(weekdayDate(d), { weekday: "short", timeZone: "UTC" })}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div>
          <Segmented
            label={t("audienceLabel")}
            options={AUDIENCES.map((a) => ({ value: a, label: t(`audience.${a}`) }))}
            value={form.audience}
            onChange={(a) => set("audience", a)}
          />
          {form.audience === "chats" && (
            <>
              <textarea
                value={form.chatJids}
                onChange={(e) => set("chatJids", e.target.value)}
                placeholder={t("chatsPlaceholder")}
                className="input mt-2 min-h-[90px] w-full resize-y py-2 font-mono text-[12px]"
              />
              <div className="mt-1 text-[11.5px] text-[var(--fg-3)]">
                {t("chatsHint", { count: chatCount, max: SCHEDULED_SEND_LIMITS.chatJids })}
              </div>
            </>
          )}
        </div>

        {regionFilter && (
          <Field label={t("regionsLabel")} hint={t("regionsHint")}>
            <div className="flex flex-wrap gap-1.5">
              {form.regions.map((r) => (
                <span
                  key={r}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12px]"
                  style={{ background: "rgba(91,140,255,0.10)", border: "1px solid rgba(91,140,255,0.20)", color: "#cfd9ff" }}
                >
                  {r}
                  <button
                    type="button"
                    onClick={() => set("regions", form.regions.filter((x) => x !== r))}
                    className="ml-1 text-[var(--fg-3)] hover:text-rose-300"
                    aria-label={t("removeRegion", { region: r })}
                  >
                    <Icon name="x" size={10} />
                  </button>
                </span>
              ))}
            </div>
            {regions.length > 0 ? (
              <select
                className="input mt-2 w-full cursor-pointer pr-8"
                value=""
                onChange={(e) => addRegion(e.target.value)}
              >
                <option value="">{t("addRegion")}</option>
                {regions
                  .filter((r) => !form.regions.includes(r))
                  .map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
              </select>
            ) : (
              <div className="mt-2 flex gap-2">
                <input
                  className="input flex-1"
                  value={regionDraft}
                  placeholder={t("regionPlaceholder")}
                  onChange={(e) => setRegionDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addRegion(regionDraft);
                    }
                  }}
                />
                <Button size="sm" variant="secondary" icon="plus" onClick={() => addRegion(regionDraft)}>
                  {t("add")}
                </Button>
              </div>
            )}
          </Field>
        )}

        {platforms.length > 0 && (
          <Field label={t("platformsLabel")} hint={form.platforms.length === 0 ? t("allPlatformsNote") : undefined}>
            <div className="flex flex-wrap gap-x-4 gap-y-1.5">
              {platforms.map(({ platform }) => (
                <label key={platform} className="flex cursor-pointer items-center gap-2 text-[12.5px]">
                  <input
                    type="checkbox"
                    checked={form.platforms.includes(platform)}
                    onChange={() =>
                      set(
                        "platforms",
                        form.platforms.includes(platform)
                          ? form.platforms.filter((p: BroadcastPlatform) => p !== platform)
                          : [...form.platforms, platform],
                      )
                    }
                    className="h-3.5 w-3.5 accent-[var(--acc)]"
                  />
                  {t(`platform.${platform}`)}
                </label>
              ))}
            </div>
          </Field>
        )}

        {!send && (
          <label className="flex cursor-pointer items-center gap-2 text-[12.5px]">
            <input
              type="checkbox"
              checked={paused}
              onChange={(e) => setPaused(e.target.checked)}
              className="h-3.5 w-3.5 accent-[var(--acc)]"
            />
            {t("createPaused")}
          </label>
        )}
      </div>
    </Modal>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 text-[12px] font-semibold">{label}</div>
      {children}
      {hint && <div className="mt-1 text-[11.5px] text-[var(--fg-3)]">{hint}</div>}
    </div>
  );
}
