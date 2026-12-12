"use client";

import { useFormatter, useNow, useTranslations } from "next-intl";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { Notice } from "@/components/bot/controls";
import { Badge } from "@/components/primitives";
import { patchSettingsAction, resetSettingAction } from "@/lib/actions/settings";
import type { Processes, Setting, SettingValue } from "@/lib/bot-api";
import { processValueRows } from "@/lib/settings-shared";
import { parseBotDate } from "@/lib/utils";

const WHITELIST_KEY = "whitelist_phones";

function fmtVal(v: SettingValue, type: Setting["type"]): string {
  if (v === null || v === undefined) return "—";
  if (type === "bool") return v ? "true" : "false";
  if (v === "") return "∅";
  return String(v);
}

// ── bool toggle ───────────────────────────────────────────────────────────────
function Toggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={value}
      onClick={() => onChange(!value)}
      className="relative h-5 w-9 rounded-full transition-colors"
      style={{ background: value ? "var(--acc)" : "rgba(255,255,255,0.10)" }}
    >
      <span
        className="absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white transition-transform"
        style={{ transform: value ? "translateX(16px)" : "translateX(0)" }}
      />
    </button>
  );
}

// ── whitelist chip editor (str value, comma-separated) ────────────────────────
function ListEditor({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const items = value ? value.split(",").map((s) => s.trim()).filter(Boolean) : [];
  const [draft, setDraft] = useState("");
  const t = useTranslations("Settings");

  const commit = (next: string[]) => onChange(next.join(","));
  const add = () => {
    const v = draft.trim();
    if (!v || items.includes(v)) {
      setDraft("");
      return;
    }
    commit([...items, v]);
    setDraft("");
  };

  return (
    <div className="w-[420px] max-w-full">
      <div className="flex min-h-[42px] flex-wrap gap-1.5 rounded-lg border border-[var(--line-2)] bg-[var(--bg-2)] p-2">
        {items.length === 0 && (
          <span className="px-1.5 py-1 text-[11.5px] italic text-[var(--fg-3)]">
            {t("listEmpty")}
          </span>
        )}
        {items.map((v) => (
          <span
            key={v}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 font-mono text-[11.5px]"
            style={{ background: "rgba(91,140,255,0.10)", border: "1px solid rgba(91,140,255,0.20)", color: "#cfd9ff" }}
          >
            <Icon name={v.endsWith("@g.us") ? "users" : "user"} size={10} />
            {v}
            <button
              onClick={() => commit(items.filter((x) => x !== v))}
              className="ml-1 text-[var(--fg-3)] transition-colors hover:text-rose-300"
              aria-label={t("removeAria", { value: v })}
            >
              <Icon name="x" size={10} />
            </button>
          </span>
        ))}
      </div>
      <div className="mt-2 flex gap-2">
        <input
          className="input flex-1 font-mono text-[12px]"
          placeholder={t("listPlaceholder")}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
        />
        <Button size="sm" variant="secondary" icon="plus" onClick={add}>
          {t("add")}
        </Button>
      </div>
      <div className="mt-1.5 text-[11px] leading-relaxed text-[var(--fg-3)]">
        {t("listNote")}
      </div>
    </div>
  );
}

// ── control by type ───────────────────────────────────────────────────────────
function SettingControl({
  item,
  value,
  onChange,
}: {
  item: Setting;
  value: SettingValue;
  onChange: (v: SettingValue) => void;
}) {
  if (item.secret) {
    return (
      <span className="inline-flex items-center gap-2 font-mono text-[12px] text-[var(--fg-2)]">
        <Icon name="shield" size={12} className="text-[var(--fg-3)]" />
        {"********"}
      </span>
    );
  }
  if (!item.hot) {
    return <span className="text-right font-mono text-[12px] text-[var(--fg-2)]">{fmtVal(value, item.type)}</span>;
  }
  if (item.key === WHITELIST_KEY) {
    return <ListEditor value={typeof value === "string" ? value : ""} onChange={onChange} />;
  }
  if (item.type === "bool") {
    return <Toggle value={!!value} onChange={onChange} />;
  }
  if (item.choices && item.choices.length > 0) {
    return (
      <select
        className="input min-w-[200px] max-w-full cursor-pointer pr-8 font-mono"
        value={String(value ?? "")}
        onChange={(e) => {
          const v = e.target.value;
          onChange(item.type === "int" ? parseInt(v, 10) : item.type === "float" ? Number(v) : v);
        }}
      >
        {item.choices.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    );
  }
  if (item.type === "int") {
    return (
      <input
        type="number"
        className="input w-[140px] max-w-full font-mono"
        value={value === null ? "" : Number(value)}
        onChange={(e) => onChange(e.target.value === "" ? 0 : parseInt(e.target.value, 10))}
      />
    );
  }
  if (item.type === "float") {
    const num = typeof value === "number" ? value : Number(value ?? 0);
    return (
      <div className="flex w-[260px] max-w-full items-center gap-3">
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={num}
          onChange={(e) => onChange(Number(e.target.value))}
          className="flex-1 accent-[var(--acc)]"
        />
        <span className="w-12 text-right font-mono text-[12px] tabular-nums text-[var(--fg-1)]">
          {num.toFixed(2)}
        </span>
      </div>
    );
  }
  return (
    <input
      className="input w-[260px] max-w-full font-mono"
      value={String(value ?? "")}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

function ApplyTag({ hot }: { hot: boolean }) {
  const t = useTranslations("Settings");
  return hot ? (
    <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-wider text-emerald-300/90">
      <span className="dot dot-ok" style={{ width: 5, height: 5 }} /> {t("applyLive")}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-wider text-amber-300/90">
      <Icon name="refresh" size={10} /> {t("applyRedeploy")}
    </span>
  );
}

function SettingRow({
  item,
  committed,
  pending,
  onChange,
  onReset,
}: {
  item: Setting;
  committed: SettingValue;
  pending: SettingValue | undefined;
  onChange: (v: SettingValue) => void;
  onReset: () => void;
}) {
  const effective = pending !== undefined ? pending : committed;
  const changed = pending !== undefined;
  const overridden = item.source === "override";
  const t = useTranslations("Settings");

  return (
    <div className="hairline-b grid grid-cols-1 items-start gap-4 px-4 py-4 last:border-b-0 md:px-5 lg:grid-cols-[1fr_auto]">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2.5">
          <code className="font-mono text-[12.5px] font-semibold tracking-tight text-[var(--fg-0)]">{item.key}</code>
          <ApplyTag hot={item.hot} />
          {item.secret && (
            <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-wider text-rose-300/90">
              <Icon name="shield" size={10} /> {t("secret")}
            </span>
          )}
          {overridden && !item.secret && (
            <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-wider text-sky-300">
              <Icon name="edit" size={10} /> {t("overridden")}
            </span>
          )}
          {changed && (
            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-amber-300">· {t("pending")}</span>
          )}
          {item.restart_pending && <Badge tone="warn">{t("restartPending")}</Badge>}
        </div>
        <div className="mt-1 max-w-2xl text-[12.5px] leading-relaxed text-[var(--fg-2)]">{item.description}</div>

        {overridden && !item.secret && item.hot && item.key !== WHITELIST_KEY && (
          <div className="mt-1.5 flex flex-wrap items-center gap-2 font-mono text-[11.5px] text-[var(--fg-3)]">
            <span>{t("defaultPrefix")}</span>
            <span className="text-[var(--fg-2)]">{fmtVal(item.default, item.type)}</span>
            <button
              onClick={onReset}
              className="ml-1 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[var(--fg-2)] transition-colors hover:bg-[var(--bg-2)] hover:text-[var(--fg-0)]"
            >
              <Icon name="refresh" size={10} /> {t("reset")}
            </button>
          </div>
        )}
        {overridden && !item.secret && item.hot && item.key === WHITELIST_KEY && (
          <div className="mt-1.5">
            <button
              onClick={onReset}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[11.5px] text-[var(--fg-2)] transition-colors hover:bg-[var(--bg-2)] hover:text-[var(--fg-0)]"
            >
              <Icon name="refresh" size={10} /> {t("resetToDefault")}
            </button>
          </div>
        )}

        {changed && (
          <div className="mt-1.5 font-mono text-[11.5px]">
            <span className="text-[var(--fg-3)] line-through">{fmtVal(committed, item.type)}</span>
            <span className="mx-1.5 text-[var(--fg-2)]">→</span>
            <span className="text-sky-300">{fmtVal(effective, item.type)}</span>
          </div>
        )}

        <ProcessValues item={item} />

        {!item.hot && !item.secret && (
          <div className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] text-[var(--fg-3)]">
            <Icon name="alertCircle" size={11} /> {t("readOnlyNote")}
          </div>
        )}
      </div>

      <div className="shrink-0 justify-self-start lg:justify-self-end">
        <SettingControl item={item} value={effective} onChange={onChange} />
      </div>
    </div>
  );
}

/**
 * What each live process holds for this setting (bots with process heartbeats). Shown when
 * the processes disagree, or for a restart-only setting, where a process keeps the value it
 * read at startup.
 */
function ProcessValues({ item }: { item: Setting }) {
  const t = useTranslations("Settings");
  const f = useFormatter();
  const now = useNow();
  const rows = processValueRows(item.processes, { value: item.value, hot: item.hot, secret: item.secret === true });
  if (rows.length === 0 || (item.hot && !rows.some((r) => r.stale))) return null;
  return (
    <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[11.5px] text-[var(--fg-3)]">
      {rows.map((r) => (
        <span key={`${r.process}:${r.instance}`} className={r.stale ? "text-amber-300/90" : undefined}>
          {r.process}
          {rows.filter((x) => x.process === r.process).length > 1 && <span className="text-[var(--fg-3)]">@{r.instance.slice(0, 8)}</span>}
          : <span className={r.stale ? undefined : "text-[var(--fg-2)]"}>{fmtVal(r.value, item.type)}</span>
          {r.stale && (
            <span>
              {" "}
              ({t("staleProcess", { since: f.relativeTime(parseBotDate(r.started_at), now) })})
            </span>
          )}
        </span>
      ))}
    </div>
  );
}

/** Live processes from their heartbeats: what runs, since when, on which prompt code. */
function ProcessesCard({ processes }: { processes: Processes }) {
  const t = useTranslations("Settings");
  const f = useFormatter();
  const now = useNow();
  return (
    <div className="card overflow-hidden">
      <div className="hairline-b flex items-center justify-between px-5 py-3">
        <h3 className="text-[13.5px] font-semibold tracking-tight">{t("processesTitle")}</h3>
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-3)]">
          {t("processesCount", { count: processes.processes.length })}
        </span>
      </div>
      {processes.prompt_code_mismatch && (
        <div className="hairline-b px-5 py-3">
          <Notice tone="bad" icon="alert">
            {t("promptCodeMismatch")}
          </Notice>
        </div>
      )}
      {processes.processes.length === 0 ? (
        <div className="px-5 py-4 text-[12.5px] text-[var(--fg-3)]">{t("noProcesses")}</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--fg-3)]">
                <th className="px-5 py-2 text-left">{t("colProcess")}</th>
                <th className="px-3 py-2 text-left">{t("colInstance")}</th>
                <th className="px-3 py-2 text-left">{t("colStarted")}</th>
                <th className="px-3 py-2 text-left">{t("colLastSeen")}</th>
                <th className="px-5 py-2 text-left">{t("colPromptCode")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {processes.processes.map((p) => (
                <tr key={`${p.process}:${p.instance}:${p.pid}`}>
                  <td className="px-5 py-2 font-mono font-semibold">{p.process}</td>
                  <td className="px-3 py-2 font-mono text-[var(--fg-2)]">
                    {p.instance} <span className="text-[var(--fg-3)]">· pid {p.pid}</span>
                  </td>
                  <td className="px-3 py-2 text-[var(--fg-2)]" title={p.started_at}>
                    {f.relativeTime(parseBotDate(p.started_at), now)}
                  </td>
                  <td className="px-3 py-2 text-[var(--fg-2)]" title={p.last_seen_at}>
                    {f.relativeTime(parseBotDate(p.last_seen_at), now)}
                  </td>
                  <td className="px-5 py-2 font-mono text-[var(--fg-2)]" title={p.prompt_code_hash}>
                    {p.prompt_code_hash.slice(0, 10)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function SettingsForm({
  botId,
  initial,
  processes = null,
}: {
  botId: string;
  initial: Setting[];
  /** From /admin/processes; null on bots without process heartbeats. */
  processes?: Processes | null;
}) {
  const [items, setItems] = useState<Setting[]>(initial);
  const [pending, setPending] = useState<Record<string, SettingValue>>({});
  const [saving, startTransition] = useTransition();
  const t = useTranslations("Settings");
  const common = useTranslations("Common");

  const committed = useMemo(
    () => Object.fromEntries(items.map((it) => [it.key, it.value])) as Record<string, SettingValue>,
    [items],
  );

  const groups = useMemo(() => {
    const m = new Map<string, Setting[]>();
    for (const it of items) {
      const arr = m.get(it.category) ?? [];
      arr.push(it);
      m.set(it.category, arr);
    }
    return [...m.entries()];
  }, [items]);

  const onChange = (key: string, val: SettingValue) => {
    setPending((p) => {
      const same = JSON.stringify(val) === JSON.stringify(committed[key]);
      const next = { ...p };
      if (same) {
        delete next[key];
        return next;
      }
      next[key] = val;
      return next;
    });
  };

  const onResetRow = (item: Setting) => {
    // Per the contract, "reset to default" is an immediate DELETE /admin/settings/{key},
    // not a staged value — that's what clears the override (source → default).
    startTransition(async () => {
      const res = await resetSettingAction(botId, item.key);
      if (res.ok) {
        setItems(res.settings.settings);
        setPending((p) => {
          const next = { ...p };
          delete next[item.key];
          return next;
        });
        toast.success(t("resetToast", { key: item.key }));
      } else {
        toast.error(res.error);
      }
    });
  };

  const pendingKeys = Object.keys(pending);

  const save = () => {
    startTransition(async () => {
      const res = await patchSettingsAction(botId, pending);
      if (res.ok) {
        setItems(res.settings.settings);
        setPending({});
        toast.success(t("patchedToast", { count: pendingKeys.length }));
      } else {
        toast.error(res.error);
      }
    });
  };

  const discard = () => setPending({});

  return (
    <div className="mx-auto max-w-[1200px] px-4 pb-32 pt-6 md:px-6">
      <div className="space-y-5">
        {processes && <ProcessesCard processes={processes} />}
        {groups.map(([cat, settings]) => (
          <div key={cat} className="card overflow-hidden">
            <div className="hairline-b flex items-center justify-between px-5 py-3">
              <h3 className="text-[13.5px] font-semibold capitalize tracking-tight">{cat.replace(/_/g, " ")}</h3>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-3)]">
                {t("settingsCount", { count: settings.length })}
              </span>
            </div>
            {settings.map((it) => (
              <SettingRow
                key={it.key}
                item={it}
                committed={committed[it.key]}
                pending={pending[it.key]}
                onChange={(v) => onChange(it.key, v)}
                onReset={() => onResetRow(it)}
              />
            ))}
          </div>
        ))}
      </div>

      {pendingKeys.length > 0 && (
        // Phones: float above the bottom tab nav (76px = 56 nav + ~20 gap, plus the
        // home-indicator inset); desktop pins to bottom-6.
        <div className="fixed bottom-[calc(76px+env(safe-area-inset-bottom))] left-1/2 z-30 w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 sm:w-auto md:bottom-6">
          <div
            className="card flex items-center justify-between gap-3 px-4 py-2.5 shadow-2xl sm:justify-start sm:gap-4"
            style={{ background: "rgba(22,26,34,0.92)", backdropFilter: "blur(12px)", border: "1px solid var(--line-2)" }}
          >
            <div className="flex items-center gap-2 text-[12.5px]">
              <span className="dot dot-warn dot-pulse-warn" />
              <span>
                <span className="font-semibold">{pendingKeys.length}</span>{" "}
                {t("pendingChangeLabel", { count: pendingKeys.length })}
              </span>
              <span className="hidden font-mono text-[11px] text-[var(--fg-3)] sm:inline">
                PATCH /admin/settings
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="ghost" onClick={discard} disabled={saving}>
                {t("discard")}
              </Button>
              <Button size="sm" variant="primary" icon="save" onClick={save} loading={saving}>
                {saving ? common("saving") : t("saveChanges")}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
