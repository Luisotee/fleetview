import { Icon } from "@/components/icon";
import type { BotApiFailure } from "@/lib/bot-api";

const KIND_HINT: Record<BotApiFailure["kind"], string> = {
  unreachable: "The bot deployment could not be reached. Check the base URL and that it's online.",
  http: "The bot rejected the request.",
  contract: "The bot's response didn't match the expected API contract.",
};

/** Graceful error surface for a failed bot-API call inside a tab. */
export function ApiErrorCard({ title, error }: { title: string; error: BotApiFailure }) {
  return (
    <div
      className="card p-5"
      style={{
        borderColor: "rgba(239,107,107,0.30)",
        background: "linear-gradient(180deg, rgba(239,107,107,0.04), transparent 60%), var(--bg-1)",
      }}
    >
      <div className="flex items-start gap-3">
        <div className="rounded-md p-2" style={{ background: "rgba(239,107,107,0.10)" }}>
          <Icon name="alert" size={16} className="text-rose-300" />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-[14px] font-semibold tracking-tight text-rose-200">{title}</h3>
          <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--fg-1)]">{KIND_HINT[error.kind]}</p>
          <p className="mt-1.5 font-mono text-[11.5px] text-[var(--fg-3)]">
            {error.status ? `${error.status} · ` : ""}
            {error.message}
          </p>
        </div>
      </div>
    </div>
  );
}
