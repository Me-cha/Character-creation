import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  ImageOff,
  Loader2,
  Package,
  Play,
  RefreshCw,
  Save,
  X,
} from "lucide-react";
import {
  charactersApi,
  type CharacterPostDefaults,
  type CharacterRecord,
} from "../../../api/characters.ts";
import {
  audioProviderCatalog,
  imageProviderCatalog,
  speechProviderCatalog,
  videoProviderCatalog,
} from "../../../config/providers/index.ts";
import type {
  ProviderCatalog,
  ProviderDefinition,
} from "../../../types/imageGeneration.ts";
import {
  datasetsApi,
  type DatasetRecord,
  type DatasetShotEntry,
} from "../../../api/datasets.ts";
import { jobsApi } from "../../../api/jobs.ts";

const STATUS_STYLES: Record<DatasetRecord["status"], string> = {
  building: "bg-amber-500/10 text-amber-300 border-amber-500/30",
  packaging: "bg-amber-500/10 text-amber-300 border-amber-500/30",
  ready: "bg-emerald-500/10 text-emerald-300 border-emerald-500/30",
  training: "bg-blue-500/10 text-blue-300 border-blue-500/30",
  trained: "bg-emerald-500/10 text-emerald-300 border-emerald-500/30",
  failed: "bg-red-500/10 text-red-300 border-red-500/30",
};

const VIDEO_WORKFLOW_OPTIONS = [
  { value: "text-to-video", label: "Text to video" },
  { value: "image-to-video", label: "Image to video" },
  { value: "reference-to-video", label: "Reference to video" },
] as const;

export function DatasetDetailPage({
  characterId,
  onBack,
  onJobStarted,
  onSelectCharacter,
}: {
  characterId: string | null;
  onBack: () => void;
  onJobStarted: (jobId: string) => void;
  onSelectCharacter?: (id: string) => void;
}) {
  const [character, setCharacter] = useState<CharacterRecord | null>(null);
  const [dataset, setDataset] = useState<DatasetRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [packaging, setPackaging] = useState(false);
  const [training, setTraining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [characters, setCharacters] = useState<CharacterRecord[] | null>(null);
  const [preview, setPreview] = useState<DatasetShotEntry | null>(null);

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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [characterId]);

  useEffect(() => {
    if (characterId) return;
    let cancelled = false;
    charactersApi
      .list()
      .then((list) => {
        if (!cancelled) setCharacters(list);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [characterId]);

  useEffect(() => {
    if (!preview) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPreview(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [preview]);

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
      <div className="flex h-full min-h-0 flex-col overflow-y-auto">
        <header className="border-b border-white/5 px-8 py-5">
          <h2 className="text-lg font-semibold tracking-tight">Datasets</h2>
          <p className="mt-0.5 text-xs text-neutral-400">
            Pick a character to view or curate its LoRA training dataset.
          </p>
        </header>
        {error && <ErrorBanner message={error} />}
        <div className="mx-auto w-full max-w-6xl p-8">
          {characters === null ? (
            <div className="text-sm text-neutral-400">Loading characters…</div>
          ) : characters.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/10 p-10 text-center text-sm text-neutral-400">
              No characters yet. Create one in the Characters tab.
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {characters.map((c) => (
                <button
                  key={c.id}
                  onClick={() => onSelectCharacter?.(c.id)}
                  className="flex cursor-pointer flex-col items-start gap-1 rounded-2xl border border-white/5 bg-white/2 p-5 text-left transition-colors duration-200 hover:border-white/20 hover:bg-white/4 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60"
                >
                  <div className="text-sm font-semibold">{c.input.name}</div>
                  <code className="rounded bg-blue-500/10 px-1.5 py-0.5 text-[11px] text-blue-300/90">
                    {c.input.triggerWord}
                  </code>
                  <div className="mt-2 text-[11px] text-neutral-400">
                    {c.input.loraKind ?? "image"} · {c.datasetPlan.shots.length}{" "}
                    planned shots
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col overflow-x-hidden overflow-y-auto">
      <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-4 border-b border-white/5 bg-neutral-950/85 px-6 py-5 backdrop-blur sm:px-8 lg:px-10">
        <div className="min-w-0">
          <button
            onClick={onBack}
            className="mb-1.5 inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium uppercase tracking-[0.14em] text-neutral-400 transition-colors duration-200 hover:text-neutral-100"
          >
            <ArrowLeft className="h-3 w-3" />
            Characters
          </button>
          <div className="flex items-baseline gap-3">
            <h2 className="truncate text-xl font-semibold tracking-tight">
              {character?.input.name ?? "Loading…"}
            </h2>
            {character?.input.triggerWord && (
              <code className="rounded bg-blue-500/10 px-1.5 py-0.5 text-[11px] text-blue-300/90">
                {character.input.triggerWord}
              </code>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <ToolbarButton
            onClick={load}
            icon={
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              />
            }
            label="Refresh"
          />
          <ToolbarButton
            onClick={onPackage}
            disabled={!dataset || packaging}
            tone="amber"
            icon={
              packaging ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Package className="h-3.5 w-3.5" />
              )
            }
            label="Package zip"
          />
          <ToolbarButton
            onClick={onTrain}
            disabled={!dataset?.zipPath || training}
            tone="primary"
            title={
              dataset?.zipPath
                ? "Start LoRA training"
                : "Package the dataset first"
            }
            icon={
              training ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )
            }
            label="Start LoRA training"
          />
        </div>
      </header>

      {error && <ErrorBanner message={error} />}

      {dataset && character && (
        <div
          className="mx-auto flex w-full max-w-7xl min-w-0 flex-col"
          style={{
            gap: "2.5rem",
            paddingTop: "2rem",
            paddingBottom: "2.5rem",
            paddingLeft: "1.75rem",
            paddingRight: "1.75rem",
          }}
        >
          <HeroSection
            character={character}
            dataset={dataset}
            onUpdated={(next) => setCharacter(next)}
            onPreviewSheet={() => {
              if (!dataset.characterSheetUrl) return;
              setPreview({
                id: "character-sheet",
                label: `${character.input.name} — Character sheet`,
                category: "sheet",
                prompt: "",
                imageUrl: dataset.characterSheetUrl,
                approved: true,
              } as DatasetShotEntry);
            }}
          />

          <ShotCarousel
            shots={dataset.shots}
            onOpen={(shot) => setPreview(shot)}
          />
        </div>
      )}

      {preview && (
        <ShotPreviewDialog shot={preview} onClose={() => setPreview(null)} />
      )}
    </div>
  );
}

// ---------- Hero ----------

function HeroSection({
  character,
  dataset,
  onPreviewSheet,
  onUpdated,
}: {
  character: CharacterRecord;
  dataset: DatasetRecord;
  onPreviewSheet: () => void;
  onUpdated: (next: CharacterRecord) => void;
}) {
  const sizeMb =
    dataset.zipSizeBytes != null
      ? (dataset.zipSizeBytes / 1024 / 1024).toFixed(1)
      : null;

  return (
    <section
      className="grid min-w-0"
      style={{
        gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))",
        gap: "2rem",
      }}
    >
      {/* Character sheet */}
      <div className="flex min-w-0 flex-col gap-3">
        <SectionLabel>Character sheet</SectionLabel>
        <button
          type="button"
          onClick={onPreviewSheet}
          disabled={!dataset.characterSheetUrl}
          className="group relative flex min-h-60 w-full items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-white/2 p-3 transition-colors duration-200 hover:border-white/25 disabled:cursor-default disabled:hover:border-white/10"
        >
          {dataset.characterSheetUrl ? (
            <>
              <img
                src={dataset.characterSheetUrl}
                alt={`${character.input.name} character sheet`}
                className="max-h-110 w-full cursor-zoom-in rounded-lg object-contain transition-opacity duration-200 group-hover:opacity-90"
              />
              <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-linear-to-t from-black/70 to-transparent px-3 py-2 text-[11px] text-neutral-200 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
                Click to view full size
              </div>
            </>
          ) : (
            <div className="flex h-56 w-full flex-col items-center justify-center gap-2 text-xs text-neutral-500">
              <ImageOff className="h-5 w-5" />
              No character sheet yet
            </div>
          )}
        </button>

        <PostDefaultsPanel character={character} onUpdated={onUpdated} />
      </div>

      {/* Character info */}
      <div className="flex min-w-0 flex-col gap-6 rounded-2xl border border-white/10 bg-white/2 p-6 sm:p-7">
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill status={dataset.status} />
          <MetaPill>{character.input.loraKind ?? "image"} LoRA</MetaPill>
          <MetaPill>{character.input.targetAspectRatio ?? "3:4"}</MetaPill>
          <MetaPill>{dataset.shots.length} shots captured</MetaPill>
          <MetaPill>{character.datasetPlan.shots.length} planned</MetaPill>
        </div>

        <div
          className="grid"
          style={{
            gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
            columnGap: "2rem",
            rowGap: "2rem",
          }}
        >
          {character.input.concept && (
            <Block label="Concept" value={character.input.concept} />
          )}
          {character.input.visualStyle && (
            <Block label="Visual style" value={character.input.visualStyle} />
          )}
          {character.input.mustInclude &&
            character.input.mustInclude.length > 0 && (
              <TagRow
                label="Must include"
                tags={character.input.mustInclude}
                tone="emerald"
              />
            )}
          {character.input.avoid && character.input.avoid.length > 0 && (
            <TagRow label="Avoid" tags={character.input.avoid} tone="red" />
          )}
          {character.input.notes && (
            <Block label="Notes" value={character.input.notes} />
          )}
        </div>

        <div className="h-px bg-white/5" />

        <div
          className="grid"
          style={{
            gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
            columnGap: "2rem",
            rowGap: "1.25rem",
          }}
        >
          <MetaField
            label="Base model"
            value={character.trainingPlan.baseModel}
            mono
          />
          <MetaField
            label="Repeats"
            value={String(character.trainingPlan.recommendedRepeats)}
          />
          <MetaField
            label="Resolution"
            value={character.trainingPlan.recommendedResolution}
          />
        </div>

        {character.trainingPlan.captionStrategy && (
          <Block
            label="Caption strategy"
            value={character.trainingPlan.captionStrategy}
          />
        )}

        <div className="flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-white/5 pt-5">
          {dataset.zipPath && (
            <a
              href={datasetsApi.archiveUrl(dataset.id)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-200 transition-colors duration-200 hover:bg-emerald-500/20"
            >
              <Download className="h-3.5 w-3.5" />
              Download zip
              {sizeMb && (
                <span className="text-emerald-300/70">· {sizeMb} MB</span>
              )}
              {dataset.zipParts.length > 1 && (
                <span className="text-emerald-300/70">
                  · {dataset.zipParts.length} parts
                </span>
              )}
            </a>
          )}
          <span
            className="truncate font-mono text-[11px] text-neutral-500"
            title={dataset.folderPath}
          >
            {dataset.folderPath}
          </span>
        </div>
      </div>
    </section>
  );
}

// ---------- Post Defaults ----------

const ASPECT_RATIO_OPTIONS = [
  "1:1",
  "3:4",
  "4:3",
  "9:16",
  "16:9",
  "2:3",
  "3:2",
];
const REEL_SECONDS_OPTIONS = [5, 6, 8, 10, 15, 20, 30];

function PostDefaultsPanel({
  character,
  onUpdated,
}: {
  character: CharacterRecord;
  onUpdated: (next: CharacterRecord) => void;
}) {
  const initial = useMemo<CharacterPostDefaults>(
    () => character.input.postDefaults ?? {},
    [character.input.postDefaults],
  );
  const [form, setForm] = useState<CharacterPostDefaults>(initial);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setForm(initial);
    setSavedAt(null);
  }, [initial]);

  const dirty = useMemo(
    () => JSON.stringify(form) !== JSON.stringify(initial),
    [form, initial],
  );

  const patch = <K extends keyof CharacterPostDefaults>(
    key: K,
    value: CharacterPostDefaults[K] | undefined,
  ) => {
    setForm((prev) => {
      const next = { ...prev };
      if (value === undefined || value === "" || value === null) {
        delete next[key];
      } else {
        next[key] = value;
      }
      return next;
    });
    setSavedAt(null);
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const updated = await charactersApi.update(character.id, {
        ...character.input,
        postDefaults: form,
      });
      onUpdated(updated);
      setSavedAt(Date.now());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const reset = () => {
    setForm(initial);
    setError(null);
    setSavedAt(null);
  };

  return (
    <div className="flex min-w-0 flex-col gap-4 rounded-2xl border border-white/10 bg-white/2 p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <SectionLabel>Post defaults</SectionLabel>
          <p className="text-[11px] leading-relaxed text-neutral-400">
            Defaults applied when generating posts for this character.
          </p>
        </div>
        {savedAt && !dirty && (
          <span className="inline-flex items-center gap-1 text-[10px] text-emerald-300">
            <Check className="h-3 w-3" />
            Saved
          </span>
        )}
      </div>

      <ProviderModelSelect
        label="Image"
        catalog={imageProviderCatalog}
        providerId={form.imageProviderId}
        modelId={form.imageModelId}
        onProviderChange={(v) => {
          patch("imageProviderId", v);
          patch("imageModelId", undefined);
        }}
        onModelChange={(v) => patch("imageModelId", v)}
      />
      <ProviderModelSelect
        label="Video"
        catalog={videoProviderCatalog}
        providerId={form.videoProviderId}
        modelId={form.videoModelId}
        onProviderChange={(v) => {
          patch("videoProviderId", v);
          patch("videoModelId", undefined);
        }}
        onModelChange={(v) => patch("videoModelId", v)}
      />
      <div className="flex flex-col gap-1.5">
        <FormSelect
          label="Video workflow"
          value={form.defaultVideoGenerationType ?? ""}
          onChange={(v) =>
            patch(
              "defaultVideoGenerationType",
              (v ||
                undefined) as CharacterPostDefaults["defaultVideoGenerationType"],
            )
          }
          options={VIDEO_WORKFLOW_OPTIONS.map((option) => ({
            value: option.value,
            label: option.label,
          }))}
          placeholder="Auto"
        />
        <p className="text-[11px] leading-relaxed text-neutral-500">
          Preferred video workflow for this character. The planner and runtime
          will prefer this mode when the selected model supports it, otherwise
          they fall back to a compatible option.
        </p>
      </div>
      <ProviderModelSelect
        label="Audio"
        catalog={audioProviderCatalog}
        providerId={form.audioProviderId}
        modelId={form.audioModelId}
        onProviderChange={(v) => {
          patch("audioProviderId", v);
          patch("audioModelId", undefined);
        }}
        onModelChange={(v) => patch("audioModelId", v)}
      />
      <ProviderModelSelect
        label="Speech"
        catalog={speechProviderCatalog}
        providerId={form.speechProviderId}
        modelId={form.speechModelId}
        onProviderChange={(v) => {
          patch("speechProviderId", v);
          patch("speechModelId", undefined);
        }}
        onModelChange={(v) => patch("speechModelId", v)}
      />

      <div
        className="grid"
        style={{
          gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
          columnGap: "0.75rem",
          rowGap: "0.75rem",
        }}
      >
        <FormSelect
          label="Aspect ratio"
          value={form.defaultAspectRatio ?? ""}
          onChange={(v) => patch("defaultAspectRatio", v || undefined)}
          options={ASPECT_RATIO_OPTIONS.map((v) => ({ value: v, label: v }))}
        />
        <FormSelect
          label="Reel seconds"
          value={
            form.defaultReelSeconds != null
              ? String(form.defaultReelSeconds)
              : ""
          }
          onChange={(v) =>
            patch("defaultReelSeconds", v ? Number(v) : undefined)
          }
          options={REEL_SECONDS_OPTIONS.map((v) => ({
            value: String(v),
            label: `${v}s`,
          }))}
        />
      </div>

      <FormInput
        label="Speech voice id"
        value={form.speechVoiceId ?? ""}
        onChange={(v) => patch("speechVoiceId", v || undefined)}
        placeholder="provider-specific voice id"
      />

      <FormTextarea
        label="Negative prompt"
        value={form.defaultNegativePrompt ?? ""}
        onChange={(v) => patch("defaultNegativePrompt", v || undefined)}
        placeholder="blurry, low-res, watermark..."
        rows={2}
      />

      {error && (
        <p className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-[11px] text-red-200">
          {error}
        </p>
      )}

      <div className="flex items-center gap-2 pt-1">
        <button
          type="button"
          onClick={save}
          disabled={!dirty || saving}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-200 transition-colors duration-200 hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-white/5 disabled:text-neutral-500"
        >
          {saving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Save className="h-3.5 w-3.5" />
          )}
          Save defaults
        </button>
        <button
          type="button"
          onClick={reset}
          disabled={!dirty || saving}
          className="inline-flex cursor-pointer items-center rounded-lg border border-white/10 px-3 py-1.5 text-xs font-medium text-neutral-300 transition-colors duration-200 hover:border-white/25 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
        >
          Reset
        </button>
      </div>
    </div>
  );
}

function ProviderModelSelect({
  label,
  catalog,
  providerId,
  modelId,
  onProviderChange,
  onModelChange,
}: {
  label: string;
  catalog: ProviderCatalog;
  providerId: string | undefined;
  modelId: string | undefined;
  onProviderChange: (value: string | undefined) => void;
  onModelChange: (value: string | undefined) => void;
}) {
  const provider: ProviderDefinition | undefined = catalog.providers.find(
    (p) => p.id === providerId,
  );

  return (
    <div className="flex flex-col gap-1.5">
      <div className="text-[10px] font-semibold tracking-[0.14em] text-neutral-500 uppercase">
        {label}
      </div>
      <div
        className="grid"
        style={{
          gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
          columnGap: "0.5rem",
          rowGap: "0.5rem",
        }}
      >
        <FormSelect
          value={providerId ?? ""}
          onChange={(v) => onProviderChange(v || undefined)}
          options={catalog.providers.map((p) => ({
            value: p.id,
            label: p.label,
          }))}
          placeholder="Provider"
        />
        <FormSelect
          value={modelId ?? ""}
          onChange={(v) => onModelChange(v || undefined)}
          options={
            provider?.models.map((m) => ({ value: m.id, label: m.label })) ?? []
          }
          placeholder={provider ? "Model" : "Pick provider first"}
          disabled={!provider}
        />
      </div>
    </div>
  );
}

function FormSelect({
  label,
  value,
  onChange,
  options,
  placeholder,
  disabled,
}: {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  placeholder?: string;
  disabled?: boolean;
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      {label && (
        <span className="text-[10px] font-semibold tracking-[0.14em] text-neutral-500 uppercase">
          {label}
        </span>
      )}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        className="w-full min-w-0 cursor-pointer rounded-md border border-white/10 bg-neutral-900 px-2.5 py-1.5 text-xs text-neutral-200 outline-none transition-colors duration-200 hover:border-white/25 focus:border-white/40 disabled:cursor-not-allowed disabled:opacity-40"
      >
        <option value="">{placeholder ?? "—"}</option>
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function FormInput({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="text-[10px] font-semibold tracking-[0.14em] text-neutral-500 uppercase">
        {label}
      </span>
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full min-w-0 rounded-md border border-white/10 bg-neutral-900 px-2.5 py-1.5 text-xs text-neutral-200 outline-none transition-colors duration-200 placeholder:text-neutral-600 hover:border-white/25 focus:border-white/40"
      />
    </label>
  );
}

function FormTextarea({
  label,
  value,
  onChange,
  placeholder,
  rows = 3,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  rows?: number;
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="text-[10px] font-semibold tracking-[0.14em] text-neutral-500 uppercase">
        {label}
      </span>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        rows={rows}
        className="w-full min-w-0 resize-y rounded-md border border-white/10 bg-neutral-900 px-2.5 py-1.5 text-xs leading-relaxed text-neutral-200 outline-none transition-colors duration-200 placeholder:text-neutral-600 hover:border-white/25 focus:border-white/40"
      />
    </label>
  );
}

// ---------- Carousel ----------

function ShotCarousel({
  shots,
  onOpen,
}: {
  shots: DatasetShotEntry[];
  onOpen: (shot: DatasetShotEntry) => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const updateEdges = () => {
    const node = ref.current;
    if (!node) return;
    setCanLeft(node.scrollLeft > 2);
    setCanRight(node.scrollLeft + node.clientWidth < node.scrollWidth - 2);
  };

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    updateEdges();
    node.addEventListener("scroll", updateEdges, { passive: true });
    window.addEventListener("resize", updateEdges);
    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => updateEdges())
        : null;
    ro?.observe(node);
    return () => {
      node.removeEventListener("scroll", updateEdges);
      window.removeEventListener("resize", updateEdges);
      ro?.disconnect();
    };
  }, [shots.length]);

  const scroll = (dir: "left" | "right") => {
    const node = ref.current;
    if (!node) return;
    const delta = Math.max(280, node.clientWidth * 0.85);
    node.scrollBy({
      left: dir === "left" ? -delta : delta,
      behavior: "smooth",
    });
  };

  const approvedCount = useMemo(
    () => shots.filter((s) => s.approved).length,
    [shots],
  );

  return (
    <section className="min-w-0" style={{ display: "grid", rowGap: "1.75rem" }}>
      <div>
        <SectionLabel>Shots</SectionLabel>
        <div className="mt-1 text-lg font-semibold tracking-tight">
          {shots.length} captured
          <span className="ml-2 text-xs font-normal text-neutral-400">
            · {approvedCount} approved
          </span>
        </div>
      </div>

      {shots.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/10 p-12 text-center text-sm text-neutral-400">
          No shots captured yet. Generate images from the planned shot list to
          populate this dataset.
        </div>
      ) : (
        <div className="relative min-w-0">
          {canLeft && (
            <div className="pointer-events-none absolute inset-y-0 left-0 z-1 w-12 bg-linear-to-r from-neutral-950 to-transparent" />
          )}
          {canRight && (
            <div className="pointer-events-none absolute inset-y-0 right-0 z-1 w-12 bg-linear-to-l from-neutral-950 to-transparent" />
          )}
          <CarouselArrow
            direction="left"
            onClick={() => scroll("left")}
            disabled={!canLeft}
          />
          <CarouselArrow
            direction="right"
            onClick={() => scroll("right")}
            disabled={!canRight}
          />
          <div
            ref={ref}
            className="flex snap-x snap-mandatory gap-5 scroll-smooth pb-4"
            style={{
              overflowX: "auto",
              overflowY: "hidden",
              scrollbarWidth: "thin",
            }}
          >
            {shots.map((shot) => (
              <ShotCard key={shot.id} shot={shot} onOpen={() => onOpen(shot)} />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function ShotCard({
  shot,
  onOpen,
}: {
  shot: DatasetShotEntry;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group flex w-60 shrink-0 cursor-pointer snap-start flex-col gap-3 rounded-2xl border border-white/5 bg-white/2 p-3.5 text-left transition-colors duration-200 hover:border-white/20 hover:bg-white/4 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60"
    >
      <div className="relative aspect-square overflow-hidden rounded-xl bg-black/50">
        {shot.imageUrl ? (
          <img
            src={shot.imageUrl}
            alt={shot.label}
            loading="lazy"
            className="h-full w-full object-cover transition-opacity duration-200 group-hover:opacity-90"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-neutral-500">
            <ImageOff className="h-5 w-5" />
          </div>
        )}
        {shot.approved && (
          <span className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-full bg-emerald-500/90 px-1.5 py-0.5 text-[10px] font-medium text-black">
            <CheckCircle2 className="h-3 w-3" />
            ok
          </span>
        )}
      </div>
      <div className="min-w-0 space-y-1">
        <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-neutral-500">
          {shot.category}
        </div>
        <div className="truncate text-sm font-medium text-neutral-100">
          {shot.label}
        </div>
      </div>
      <p className="line-clamp-2 text-[11px] leading-relaxed text-neutral-400">
        {shot.prompt}
      </p>
    </button>
  );
}

function CarouselArrow({
  direction,
  onClick,
  disabled,
}: {
  direction: "left" | "right";
  onClick: () => void;
  disabled: boolean;
}) {
  const Icon = direction === "left" ? ChevronLeft : ChevronRight;
  const side = direction === "left" ? { left: "-1rem" } : { right: "-1rem" };
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={`Scroll ${direction}`}
      className="inline-flex cursor-pointer items-center justify-center rounded-full border border-white/15 bg-neutral-900/95 text-neutral-100 shadow-lg shadow-black/40 backdrop-blur transition-colors duration-200 hover:border-white/35 hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-0"
      style={{
        position: "absolute",
        top: "120px",
        transform: "translateY(-50%)",
        width: "2.5rem",
        height: "2.5rem",
        zIndex: 5,
        ...side,
      }}
    >
      <Icon className="h-5 w-5" />
    </button>
  );
}

// ---------- Preview Dialog ----------

function ShotPreviewDialog({
  shot,
  onClose,
}: {
  shot: DatasetShotEntry;
  onClose: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm"
      style={{ padding: "clamp(0.75rem, 3vw, 2rem)" }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={shot.label}
    >
      <div
        className="relative w-full overflow-hidden rounded-2xl border border-white/10 bg-neutral-950 shadow-2xl"
        style={{
          maxWidth: "min(1100px, 100%)",
          maxHeight: "100%",
          display: "grid",
          gridTemplateRows: shot.prompt
            ? "auto minmax(0, 1fr) auto"
            : "auto minmax(0, 1fr)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <header
          className="flex items-start justify-between gap-4 border-b border-white/5"
          style={{ padding: "1rem 1.5rem" }}
        >
          <div className="min-w-0">
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-neutral-400">
              {shot.category}
            </div>
            <div className="mt-1 truncate text-base font-semibold">
              {shot.label}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-white/10 bg-white/5 text-neutral-200 transition-colors duration-200 hover:border-white/25 hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </header>
        <div
          className="flex min-h-0 items-center justify-center overflow-hidden bg-black/60"
          style={{ padding: "1.25rem" }}
        >
          {shot.imageUrl ? (
            <img
              src={shot.imageUrl}
              alt={shot.label}
              className="rounded-lg object-contain"
              style={{ maxHeight: "100%", maxWidth: "100%" }}
            />
          ) : (
            <div className="text-sm text-neutral-400">No image available.</div>
          )}
        </div>
        {shot.prompt && (
          <div
            className="overflow-y-auto border-t border-white/5 text-xs leading-relaxed text-neutral-300"
            style={{ padding: "0.875rem 1.5rem", maxHeight: "11rem" }}
          >
            {shot.prompt}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- Primitives ----------

function ToolbarButton({
  onClick,
  icon,
  label,
  disabled,
  tone = "neutral",
  title,
}: {
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  disabled?: boolean;
  tone?: "neutral" | "amber" | "primary";
  title?: string;
}) {
  const base =
    "inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-50";
  const tones = {
    neutral:
      "border border-white/10 bg-white/5 text-neutral-200 hover:bg-white/10",
    amber:
      "border border-amber-500/30 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20",
    primary: "bg-blue-600 text-white hover:bg-blue-500",
  };
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`${base} ${tones[tone]}`}
    >
      {icon}
      {label}
    </button>
  );
}

function ErrorBanner({ message }: { message: string }) {
  return (
    <div className="mx-8 mt-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
      {message}
    </div>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-neutral-500">
      {children}
    </div>
  );
}

function StatusPill({ status }: { status: DatasetRecord["status"] }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${STATUS_STYLES[status]}`}
    >
      {status}
    </span>
  );
}

function MetaPill({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] text-neutral-300">
      {children}
    </span>
  );
}

function Block({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <SectionLabel>{label}</SectionLabel>
      <p className="mt-2 text-sm leading-relaxed whitespace-pre-wrap text-neutral-200 wrap-anywhere">
        {value}
      </p>
    </div>
  );
}

function MetaField({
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
      <SectionLabel>{label}</SectionLabel>
      <div
        className={`mt-1.5 text-xs leading-relaxed text-neutral-200 wrap-anywhere ${
          mono ? "font-mono" : ""
        }`}
      >
        {value}
      </div>
    </div>
  );
}

function TagRow({
  label,
  tags,
  tone,
}: {
  label: string;
  tags: string[];
  tone: "emerald" | "red";
}) {
  const tones = {
    emerald: "border-emerald-500/30 bg-emerald-500/10 text-emerald-200",
    red: "border-red-500/30 bg-red-500/10 text-red-200",
  };
  return (
    <div>
      <SectionLabel>{label}</SectionLabel>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {tags.map((t) => (
          <span
            key={t}
            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] ${tones[tone]}`}
          >
            {t}
          </span>
        ))}
      </div>
    </div>
  );
}
