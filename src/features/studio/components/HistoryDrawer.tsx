import { AnimatePresence, motion } from "motion/react";
import { History, X } from "lucide-react";
import type { HistoryItem } from "../types/studio.ts";

interface HistoryDrawerProps {
  showHistory: boolean;
  history: HistoryItem[];
  onSelect: (artifact: HistoryItem["artifact"]) => void;
  onClose?: () => void;
}

export function HistoryDrawer({
  showHistory,
  history,
  onSelect,
  onClose,
}: HistoryDrawerProps) {
  return (
    <AnimatePresence>
      {showHistory && (
        <motion.aside
          initial={{ width: 0, opacity: 0 }}
          animate={{ width: 280, opacity: 1 }}
          exit={{ width: 0, opacity: 0 }}
          transition={{ duration: 0.25, ease: "easeInOut" }}
          className="shrink-0 overflow-hidden border-l border-white/5 bg-[#0E0E11]"
        >
          <div className="flex h-full w-70 flex-col">
            <div className="flex items-center justify-between gap-2 border-b border-white/5 px-4 py-3">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-neutral-400" />
                <span className="text-xs font-bold uppercase tracking-widest text-neutral-300">
                  History
                </span>
              </div>
              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close history"
                  className="flex h-6 w-6 items-center justify-center rounded-md text-neutral-500 transition-colors hover:bg-white/5 hover:text-neutral-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <div className="flex-1 space-y-2 overflow-y-auto p-3 no-scrollbar">
              {history.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center px-4 text-center opacity-50">
                  <History className="mb-3 h-8 w-8 text-neutral-600" />
                  <p className="text-xs font-medium text-neutral-500">
                    No generations yet
                  </p>
                  <p className="mt-1 text-[10px] text-neutral-600">
                    Your generated images and videos will appear here
                  </p>
                </div>
              ) : (
                history.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => onSelect(item.artifact)}
                    className="group relative w-full overflow-hidden rounded-xl border border-white/10 bg-black transition-all hover:border-blue-500/30 hover:ring-1 hover:ring-blue-500/20 focus:outline-none"
                  >
                    <div className="aspect-square w-full overflow-hidden">
                      {item.artifact.kind === "video" ? (
                        <video
                          src={item.artifact.url}
                          poster={item.artifact.thumbnailUrl}
                          muted
                          playsInline
                          preload="metadata"
                          className="h-full w-full object-cover transition-transform group-hover:scale-105"
                        />
                      ) : item.artifact.kind === "audio" ? (
                        <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-linear-to-br from-blue-500/10 to-purple-500/10">
                          <History className="h-6 w-6 text-blue-300/70" />
                          <span className="text-[9px] uppercase tracking-widest text-neutral-400">
                            Audio
                          </span>
                        </div>
                      ) : (
                        <img
                          src={item.artifact.thumbnailUrl ?? item.artifact.url}
                          alt={item.prompt}
                          className="h-full w-full object-cover transition-transform group-hover:scale-105"
                        />
                      )}
                    </div>
                    <div className="absolute inset-0 flex flex-col justify-end bg-linear-to-t from-black/80 via-transparent to-transparent p-3 opacity-0 transition-opacity group-hover:opacity-100">
                      <span className="text-[10px] font-bold uppercase text-blue-400">
                        {item.modelLabel}
                      </span>
                      <span className="mt-0.5 text-[9px] font-bold uppercase tracking-wider text-neutral-300">
                        {item.artifact.kind}
                      </span>
                      <span className="mt-0.5 truncate text-[10px] text-neutral-400">
                        {item.prompt.slice(0, 60)}...
                      </span>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
