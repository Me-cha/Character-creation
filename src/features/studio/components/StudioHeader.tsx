import { Cpu, History, Key, Sparkles } from "lucide-react";

interface StudioHeaderProps {
  providerLabel: string;
  hasApiKey: boolean;
  historyCount: number;
  showHistory: boolean;
  onToggleHistory: () => void;
}

export function StudioHeader({
  providerLabel,
  hasApiKey,
  historyCount,
  showHistory,
  onToggleHistory,
}: StudioHeaderProps) {
  return (
    <header className="relative z-50 flex h-14 shrink-0 items-center justify-between border-b border-white/5 bg-neutral-950/80 px-5 shadow-sm backdrop-blur-xl font-medium">
      <div className="flex w-64 items-center gap-3 text-sm tracking-tight text-white/90">
        <div className="hidden items-center justify-center rounded-lg bg-linear-to-br from-blue-500 to-indigo-600 p-1.5 shadow-xs shadow-blue-500/20 sm:flex">
          <Sparkles className="h-4 w-4 text-white" />
        </div>
        AI Persona Studio
      </div>

      <div className="flex items-center justify-center gap-1.5 text-[11px] font-medium tracking-wide md:gap-3">
        <div className="hidden items-center gap-1.5 rounded-full border border-white/5 bg-white/2 px-3 py-1 text-neutral-300 md:flex">
          <Cpu className="h-3.5 w-3.5 text-blue-400" />
          {providerLabel}
        </div>
        <div
          className={`flex items-center gap-1.5 rounded-full border px-3 py-1 ${
            hasApiKey
              ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-400"
              : "border-amber-500/20 bg-amber-500/10 text-amber-400"
          }`}
        >
          <Key className="h-3 w-3" />
          {hasApiKey ? "Key Active" : "Key Required"}
        </div>
      </div>

      <div className="flex items-center gap-2">
        <button
          onClick={onToggleHistory}
          className={`relative flex items-center gap-2 rounded-lg border px-3 py-1.5 text-[11px] font-medium tracking-wide transition-all duration-200 ${
            showHistory
              ? "border-blue-500/30 bg-blue-500/10 text-blue-400"
              : "border-white/10 bg-white/5 text-neutral-400 hover:bg-white/10 hover:text-white"
          }`}
        >
          <History className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">History</span>
          {historyCount > 0 && (
            <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-blue-500/20 px-1 text-[9px] font-bold text-blue-400">
              {historyCount}
            </span>
          )}
        </button>
      </div>
    </header>
  );
}
