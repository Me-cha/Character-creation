import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, Package, Play, RefreshCw } from "lucide-react";
import {
  charactersApi,
  type CharacterRecord,
} from "../../../api/characters.ts";
import { datasetsApi, type DatasetRecord } from "../../../api/datasets.ts";
import { jobsApi } from "../../../api/jobs.ts";

export function DatasetDetailPage({
  characterId,
  onBack,
  onJobStarted,
}: {
  characterId: string | null;
  onBack: () => void;
  onJobStarted: (jobId: string) => void;
}) {
  const [character, setCharacter] = useState<CharacterRecord | null>(null);
  const [dataset, setDataset] = useState<DatasetRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [packaging, setPackaging] = useState(false);
  const [training, setTraining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    if (!characterId) return;
    setLoading(true);
    setError(null);
    try {
      const [c, d] = await Promise.all([
        charactersApi.get(characterId),
        datasetsApi.ensure(characterId),
      ]);
      setCharacter(c);
      setDataset(d);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [characterId]);

  const onPackage = async () => {
    if (!dataset) return;
    setPackaging(true);
    try {
      setDataset(await datasetsApi.package(dataset.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPackaging(false);
    }
  };

  const onTrain = async () => {
    if (!dataset) return;
    setTraining(true);
    try {
      const job = await jobsApi.startLora(dataset.id);
      onJobStarted(job.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setTraining(false);
    }
  };

  if (!characterId) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-neutral-500">
        Select a character from the Characters tab.
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto">
      <header className="flex items-center justify-between border-b border-white/5 px-6 py-4">
        <div>
          <button
            onClick={onBack}
            className="mb-1 text-[11px] uppercase tracking-wider text-neutral-500 hover:text-neutral-200"
          >
            ← Characters
          </button>
          <h2 className="text-lg font-semibold">
            {character?.input.name ?? "Loading..."}{" "}
            <code className="ml-2 text-[11px] text-blue-300/70">
              {character?.input.triggerWord}
            </code>
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={load}
            className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-neutral-300 hover:bg-white/10"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            />{" "}
            Refresh
          </button>
          <button
            onClick={onPackage}
            disabled={!dataset || packaging}
            className="flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-300 hover:bg-amber-500/20 disabled:opacity-50"
          >
            {packaging ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Package className="h-3.5 w-3.5" />
            )}
            Package zip
          </button>
          <button
            onClick={onTrain}
            disabled={!dataset?.zipPath || training}
            className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50"
            title={
              dataset?.zipPath
                ? "Start LoRA training"
                : "Package the dataset first"
            }
          >
            {training ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Play className="h-3.5 w-3.5" />
            )}
            Start LoRA training
          </button>
        </div>
      </header>

      {error && (
        <div className="mx-6 mt-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
          {error}
        </div>
      )}

      {dataset && (
        <div className="grid gap-4 p-6 md:grid-cols-[1fr_300px]">
          <section>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-neutral-300">
                Shots ({dataset.shots.length})
              </h3>
              <span className="text-[11px] text-neutral-500">
                {dataset.shots.filter((s) => s.approved).length} approved
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
              {dataset.shots.map((shot) => (
                <article
                  key={shot.id}
                  className="flex flex-col gap-2 rounded-xl border border-white/5 bg-white/[0.02] p-3"
                >
                  <div className="aspect-square overflow-hidden rounded-lg bg-black/40">
                    {shot.imageUrl ? (
                      <img
                        src={shot.imageUrl}
                        alt={shot.label}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-[10px] text-neutral-600">
                        no image
                      </div>
                    )}
                  </div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium">
                        {shot.label}
                      </div>
                      <div className="text-[10px] text-neutral-500">
                        {shot.category}
                      </div>
                    </div>
                    {shot.approved && (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                    )}
                  </div>
                  <p className="line-clamp-2 text-[11px] text-neutral-400">
                    {shot.prompt}
                  </p>
                </article>
              ))}
            </div>
          </section>
          <aside className="space-y-4">
            <Info label="Status" value={dataset.status} />
            <Info label="LoRA kind" value={dataset.loraKind} />
            <Info label="Folder" value={dataset.folderPath} mono />
            {dataset.zipPath && (
              <Info label="Zip" value={dataset.zipPath} mono />
            )}
            {dataset.zipParts.length > 1 && (
              <Info label="Parts" value={String(dataset.zipParts.length)} />
            )}
            {dataset.zipSizeBytes != null && (
              <Info
                label="Size"
                value={`${(dataset.zipSizeBytes / 1024 / 1024).toFixed(1)} MB`}
              />
            )}
          </aside>
        </div>
      )}
    </div>
  );
}

function Info({
  label,
  value,
  mono,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div>
      <div className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
        {label}
      </div>
      <div
        className={`mt-1 break-words text-xs text-neutral-200 ${mono ? "font-mono" : ""}`}
      >
        {value}
      </div>
    </div>
  );
}
