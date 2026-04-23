import { Loader2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import type { GenerationJob } from "../../../api/generate.ts";

interface ActiveJobsIndicatorProps {
  jobs: GenerationJob[];
  offsetHistoryButton: boolean;
}

export function ActiveJobsIndicator({
  jobs,
  offsetHistoryButton,
}: ActiveJobsIndicatorProps) {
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
          {jobs.slice(0, 3).map((job) => (
            <div
              key={job.id}
              className="flex items-center gap-2 rounded-full border border-blue-500/30 bg-blue-500/10 px-3 py-1.5 text-xs text-blue-100 shadow-lg shadow-blue-500/10 backdrop-blur-xl"
              title={job.prompt}
            >
              <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-300" />
              <span className="font-semibold uppercase tracking-wider text-[10px]">
                {job.status}
              </span>
              <span className="max-w-[14rem] truncate text-neutral-200">
                {job.prompt || job.modelId}
              </span>
            </div>
          ))}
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
