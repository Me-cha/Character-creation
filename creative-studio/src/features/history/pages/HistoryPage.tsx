import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { fetchHistory, type HistoryRecord } from "../../../api/history.ts";

export function HistoryPage() {
  const [service, setService] = useState<
    "" | "image" | "video" | "audio" | "speech"
  >("");
  const [records, setRecords] = useState<HistoryRecord[]>([]);
  const [loading, setLoading] = useState(false);

  const refresh = async () => {
    setLoading(true);
    try {
      setRecords(
        await fetchHistory({ service: service || undefined, limit: 80 }),
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refresh();
  }, [service]);

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto">
      <header className="flex items-center justify-between border-b border-white/5 px-6 py-4">
        <div>
          <h2 className="text-lg font-semibold">History</h2>
          <p className="text-xs text-neutral-500">
            All generations saved to Mongo + disk.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={service}
            onChange={(e) => setService(e.target.value as typeof service)}
            className="rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-neutral-200 outline-none"
          >
            <option value="">All</option>
            <option value="image">Image</option>
            <option value="video">Video</option>
            <option value="audio">Audio</option>
            <option value="speech">Speech</option>
          </select>
          <button
            onClick={refresh}
            className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-neutral-300 hover:bg-white/10"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            />{" "}
            Refresh
          </button>
        </div>
      </header>

      <div className="grid grid-cols-2 gap-3 p-6 md:grid-cols-3 xl:grid-cols-4">
        {records.map((r) => {
          const first = r.artifacts[0];
          return (
            <article
              key={r.id}
              className="flex flex-col gap-2 rounded-xl border border-white/5 bg-white/[0.02] p-3"
            >
              <div className="aspect-video overflow-hidden rounded-lg bg-black/40">
                {first?.kind === "video" ? (
                  <video
                    src={first.url}
                    controls
                    className="h-full w-full object-cover"
                  />
                ) : first?.kind === "audio" ? (
                  <div className="flex h-full w-full items-center justify-center bg-linear-to-br from-blue-500/10 to-purple-500/10 p-3">
                    <audio src={first.url} controls className="w-full" />
                  </div>
                ) : first ? (
                  <img
                    src={first.url}
                    alt={r.prompt}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-[10px] text-neutral-600">
                    {r.status}
                  </div>
                )}
              </div>
              <div className="flex items-center justify-between gap-2 text-[10px] uppercase tracking-wider text-neutral-500">
                <span>
                  {r.service} · {r.providerLabel}
                </span>
                {r.costUsd != null && (
                  <span className="rounded-full bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-300 normal-case tracking-normal">
                    ${r.costUsd.toFixed(2)}
                    {r.costInr != null && ` · ₹${r.costInr.toFixed(0)}`}
                  </span>
                )}
              </div>
              <p className="line-clamp-3 text-xs text-neutral-300">
                {r.prompt}
              </p>
            </article>
          );
        })}
        {records.length === 0 && !loading && (
          <div className="col-span-full rounded-xl border border-dashed border-white/10 p-8 text-center text-sm text-neutral-500">
            No history yet.
          </div>
        )}
      </div>
    </div>
  );
}
