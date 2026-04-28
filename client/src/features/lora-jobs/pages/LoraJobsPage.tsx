import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { jobsApi, type LoraJobRecord } from "../../../api/jobs.ts";
import {
  charactersApi,
  type CharacterRecord,
} from "../../../api/characters.ts";

function endpointLabel(endpoint: string): string {
  if (!endpoint) return "—";
  const parts = endpoint.split("/").filter(Boolean);
  return parts.slice(-2).join("/") || endpoint;
}

function statusColor(status: LoraJobRecord["status"]): string {
  switch (status) {
    case "succeeded":
      return "text-emerald-300 bg-emerald-500/10 border-emerald-500/30";
    case "failed":
    case "cancelled":
      return "text-red-300 bg-red-500/10 border-red-500/30";
    case "in_progress":
    case "uploading":
      return "text-blue-300 bg-blue-500/10 border-blue-500/30";
    default:
      return "text-neutral-300 bg-white/5 border-white/10";
  }
}

export function LoraJobsPage({
  activeJobId,
  onSelectJob,
}: {
  activeJobId?: string | null;
  onSelectJob?: (jobId: string) => void;
}) {
  const [list, setList] = useState<LoraJobRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<LoraJobRecord | null>(null);
  const [characters, setCharacters] = useState<CharacterRecord[]>([]);
  const streamRef = useRef<EventSource | null>(null);
  const activeSelectedId = selected?.id ?? activeJobId ?? null;

  const characterNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of characters) map.set(c.id, c.input.name);
    return map;
  }, [characters]);

  const refresh = async () => {
    setLoading(true);
    try {
      const [jobs, chars] = await Promise.all([
        jobsApi.list(),
        charactersApi.list().catch(() => [] as CharacterRecord[]),
      ]);
      setList(jobs);
      setCharacters(chars);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refresh();
  }, []);

  useEffect(() => {
    if (!activeJobId) {
      setSelected(null);
      return;
    }

    jobsApi
      .get(activeJobId)
      .then(setSelected)
      .catch(() => {});
  }, [activeJobId]);

  useEffect(() => {
    if (
      !selected ||
      selected.status === "succeeded" ||
      selected.status === "failed"
    ) {
      streamRef.current?.close();
      streamRef.current = null;
      return;
    }
    const es = new EventSource(jobsApi.streamUrl(selected.id));
    streamRef.current = es;
    es.addEventListener("update", (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as LoraJobRecord;
        setSelected(data);
        setList((prev) => prev.map((j) => (j.id === data.id ? data : j)));
      } catch {
        // ignore
      }
    });
    es.addEventListener("done", () => es.close());
    return () => {
      es.close();
    };
  }, [selected?.id, selected?.status]);

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      <header className="flex items-center justify-between border-b border-white/5 px-6 py-4">
        <div>
          <h2 className="text-lg font-semibold">LoRA Jobs</h2>
          <p className="text-xs text-neutral-500">
            Live training pipeline on fal.ai.
          </p>
        </div>
        <button
          onClick={refresh}
          className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-neutral-300 hover:bg-white/10"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
          />{" "}
          Refresh
        </button>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-hidden p-4 lg:grid-cols-[360px_1fr]">
        <section className="flex min-h-0 flex-col overflow-y-auto">
          {list.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 p-6 text-center text-sm text-neutral-500">
              No jobs yet. Start one from a dataset.
            </div>
          ) : (
            <ul className="space-y-2">
              {list.map((job) => {
                const charName =
                  characterNameById.get(job.characterId) ?? "Unknown character";
                return (
                  <li key={job.id}>
                    <button
                      onClick={() => {
                        setSelected(job);
                        onSelectJob?.(job.id);
                      }}
                      className={`w-full rounded-xl border px-3 py-2 text-left ${
                        activeSelectedId === job.id
                          ? "border-white/20 bg-white/10"
                          : "border-white/5 bg-white/[0.02] hover:bg-white/5"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold">
                            {charName}
                          </div>
                          <div className="truncate text-[10px] text-neutral-400">
                            {job.kind} · {endpointLabel(job.trainingEndpoint)}
                          </div>
                        </div>
                        <span
                          className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${statusColor(job.status)}`}
                        >
                          {job.status}
                        </span>
                      </div>
                      <div className="mt-1 text-[10px] text-neutral-500">
                        {new Date(job.createdAt).toLocaleString()}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="min-h-0 overflow-y-auto rounded-xl border border-white/5 bg-white/[0.02] p-4">
          {!selected ? (
            <div className="flex h-full items-center justify-center text-sm text-neutral-500">
              Select a job.
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <div className="text-sm font-semibold">
                  {characterNameById.get(selected.characterId) ??
                    "Unknown character"}
                </div>
                <div className="text-[11px] text-neutral-400">
                  {selected.kind} LoRA
                </div>
              </div>
              <div className="grid grid-cols-1 gap-2 rounded-lg border border-white/5 bg-black/20 p-3 text-[11px] sm:grid-cols-2">
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-neutral-500">
                    Training endpoint
                  </div>
                  <div className="break-all font-mono text-neutral-200">
                    {selected.trainingEndpoint || "—"}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-neutral-500">
                    Provider
                  </div>
                  <div className="text-neutral-200">{selected.provider}</div>
                </div>
                {selected.falRequestId && (
                  <div className="sm:col-span-2">
                    <div className="text-[10px] uppercase tracking-wider text-neutral-500">
                      fal request id
                    </div>
                    <div className="break-all font-mono text-neutral-300">
                      {selected.falRequestId}
                    </div>
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${statusColor(selected.status)}`}
                >
                  {selected.status}
                </span>
                {selected.status === "in_progress" && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-300" />
                )}
                <span className="text-[11px] text-neutral-500">
                  progress {Math.round(selected.progress * 100)}%
                </span>
              </div>
              {selected.resultUrl && (
                <a
                  href={selected.resultUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-200 hover:bg-emerald-500/20"
                >
                  Download LoRA weights →
                </a>
              )}
              {selected.errorMessage && (
                <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                  {selected.errorMessage}
                </div>
              )}
              <div className="space-y-1">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
                  Logs
                </div>
                <pre className="max-h-96 overflow-y-auto rounded-lg bg-black/60 p-3 text-[11px] leading-relaxed text-neutral-300">
                  {selected.logs.join("\n") || "(no logs)"}
                </pre>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
