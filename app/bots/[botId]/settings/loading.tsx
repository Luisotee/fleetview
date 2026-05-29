import { Skeleton } from "@/components/skeleton";

/** Settings placeholder — mirrors settings-form.tsx (grouped cards of setting rows). */
export default function Loading() {
  return (
    <div className="mx-auto max-w-[1200px] px-4 pb-32 pt-6 md:px-6">
      <div className="space-y-5">
        {Array.from({ length: 2 }, (_, g) => (
          <div key={g} className="card overflow-hidden">
            <div className="hairline-b flex items-center justify-between px-5 py-3">
              <Skeleton width={120} height={14} />
              <Skeleton width={70} height={11} />
            </div>
            {Array.from({ length: 4 }, (_, i) => (
              <div
                key={i}
                className="hairline-b grid grid-cols-1 items-start gap-4 px-4 py-4 last:border-b-0 md:px-5 lg:grid-cols-[1fr_auto]"
              >
                <div className="space-y-2">
                  <Skeleton width={180} height={13} />
                  <Skeleton width="80%" height={11} />
                </div>
                <Skeleton width={140} height={32} rounded="md" className="lg:justify-self-end" />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
