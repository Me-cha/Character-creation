import { Loader2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import type { GenerationJob } from "../../../api/generate.ts";

interface ActiveJobsIndicatorProps {
  jobs: GenerationJob[];
  offsetHistoryButton: boolean;
}

function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
}

export function ActiveJobsIndicator({
  jobs,
  offsetHistoryButton,
}: ActiveJobsIndicatorProps) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (jobs.length === 0) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [jobs.length]);

  return (
    <AnimatePresence>
      {jobs.length > 0 && (
        <motion.div
          key="active-jobs"
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          className={`fixed top-4 z-40 flex flex-col gap-2 lg:top-5 ${
            offsetHistoryButton ? "right-32 lg:right-36" : "right-4 lg:right-5"
          }`}
        >
          {jobs.slice(0, 3).map((job) => {
            const startIso = job.startedAt ?? job.createdAt;
            const startMs = startIso ? Date.parse(startIso) : NaN;
            const elapsed = Number.isFinite(startMs)
              ? formatElapsed(now - startMs)
              : null;
            return (
              <div
                key={job.id}
                className="flex items-center gap-2 rounded-full border border-blue-500/30 bg-blue-500/10 px-3 py-1.5 text-xs text-blue-100 shadow-lg shadow-blue-500/10 backdrop-blur-xl"
                title={job.prompt}
              >
                <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-300" />
                <span className="font-semibold uppercase tracking-wider text-[10px]">
                  {job.status}
                </span>
                {elapsed && (
                  <span className="rounded bg-blue-500/20 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-blue-100">
                    {elapsed}
                  </span>
                )}
                <span className="max-w-[14rem] truncate text-neutral-200">
                  {job.prompt || job.modelId}
                </span>
              </div>
            );
          })}
          {jobs.length > 3 && (
            <div className="self-end rounded-full bg-blue-500/10 px-2.5 py-1 text-[10px] font-semibold text-blue-200">
              +{jobs.length - 3} more
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
