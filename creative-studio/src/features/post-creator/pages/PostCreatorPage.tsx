import { startTransition, useEffect, useState, type ChangeEvent } from "react";
import { motion } from "motion/react";
import {
  AudioLines,
  Clapperboard,
  Copy,
  Image as ImageIcon,
  Link2,
  Loader2,
  Mic,
  Newspaper,
  Sparkles,
  Upload,
  WandSparkles,
  X,
} from "lucide-react";
import {
  charactersApi,
  type CharacterRecord,
} from "../../../api/characters.ts";
import type { PostAssetPrompt } from "../../../api/postCreator.ts";
import { llmProviderCatalog } from "../../../config/providers/index.ts";
import { getApiKey } from "../../settings/store/apiKeysStore.ts";
import { createReferenceImages } from "../../studio/services/referenceImageService.ts";
import type { ReferenceImage } from "../../studio/types/studio.ts";
import {
  postCreatorService,
  type PostCreatorRequest,
} from "../services/postCreatorService.ts";

const DELIVERABLE_OPTIONS = [
  { value: "instagram-reel", label: "Instagram Reel" },
  { value: "instagram-post", label: "Single Image Post" },
  { value: "instagram-carousel", label: "Carousel" },
  { value: "instagram-story", label: "Story Sequence" },
  { value: "teaser-campaign", label: "Teaser Campaign" },
];

interface PostCreatorFormState {
  characterId: string;
  task: string;
  deliverable: string;
  channels: string;
  objective: string;
  personaOverride: string;
  voiceModel: string;
  referenceUrls: string;
  referenceNotes: string;
  llmProviderId: string;
  llmModelId: string;
}

const INITIAL_FORM: PostCreatorFormState = {
  characterId: "",
  task: "",
  deliverable: DELIVERABLE_OPTIONS[0].value,
  channels: "instagram, reels",
  objective: "",
  personaOverride: "",
  voiceModel: "",
  referenceUrls: "",
  referenceNotes: "",
  llmProviderId: llmProviderCatalog.providers[0]?.id ?? "openrouter",
  llmModelId: llmProviderCatalog.providers[0]?.models[0]?.id ?? "",
};

const SERVICE_STYLES: Record<
  PostAssetPrompt["service"],
  { icon: typeof ImageIcon; label: string }
> = {
  image: { icon: ImageIcon, label: "Image" },
  video: { icon: Clapperboard, label: "Video" },
  audio: { icon: AudioLines, label: "Audio" },
  speech: { icon: Mic, label: "Speech" },
};

const EDITORIAL_STYLE = { fontFamily: "var(--font-editorial)" } as const;
const PANEL_STYLE = {
  boxShadow: "10px 10px 0 0 rgba(2, 6, 23, 0.72)",
} as const;
const BUTTON_STYLE = { boxShadow: "6px 6px 0 0 rgba(2, 6, 23, 0.72)" } as const;

function splitLines(value: string): string[] {
  return value
    .split(/\n|,/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function inputClassName() {
  return "w-full rounded-none border border-white/12 bg-[#0D1016] px-3 py-2.5 text-sm text-neutral-100 outline-none transition-colors placeholder:text-neutral-500 focus:border-blue-400/70";
}

async function copyText(text: string) {
  await navigator.clipboard.writeText(text);
}

export function PostCreatorPage() {
  const [characters, setCharacters] = useState<CharacterRecord[]>([]);
  const [form, setForm] = useState<PostCreatorFormState>(INITIAL_FORM);
  const [referenceImages, setReferenceImages] = useState<ReferenceImage[]>([]);
  const [planResult, setPlanResult] = useState<Awaited<
    ReturnType<typeof postCreatorService.planPost>
  > | null>(null);
  const [loadingCharacters, setLoadingCharacters] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedBlock, setCopiedBlock] = useState<string | null>(null);

  const llmProvider =
    llmProviderCatalog.providers.find(
      (provider) => provider.id === form.llmProviderId,
    ) ?? llmProviderCatalog.providers[0];
  const llmModels = llmProvider?.models ?? [];
  const selectedCharacter =
    characters.find((character) => character.id === form.characterId) ?? null;

  useEffect(() => {
    const loadCharacters = async () => {
      setLoadingCharacters(true);
      setError(null);
      try {
        const records = await charactersApi.list();
        startTransition(() => {
          setCharacters(records);
          setForm((current) => ({
            ...current,
            characterId: current.characterId || records[0]?.id || "",
          }));
        });
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause));
      } finally {
        setLoadingCharacters(false);
      }
    };

    loadCharacters();
  }, []);

  const handlePlan = async () => {
    if (!form.characterId) {
      setError("Choose a character before planning a post.");
      return;
    }
    if (!form.task.trim()) {
      setError("Describe the task you want the post creator to solve.");
      return;
    }

    setPlanning(true);
    setError(null);
    try {
      const payload: PostCreatorRequest = {
        characterId: form.characterId,
        task: form.task.trim(),
        deliverable: form.deliverable,
        channels: splitLines(form.channels),
        objective: form.objective.trim() || undefined,
        personaOverride: form.personaOverride.trim() || undefined,
        voiceModel: form.voiceModel.trim() || undefined,
        referenceUrls: splitLines(form.referenceUrls),
        referenceNotes: splitLines(form.referenceNotes),
        referenceImages: referenceImages.map((image) => image.name),
        llmProviderId: form.llmProviderId,
        llmModelId: form.llmModelId || undefined,
        apiKey: getApiKey(form.llmProviderId),
      };
      const response = await postCreatorService.planPost(payload);
      startTransition(() => setPlanResult(response));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setPlanning(false);
    }
  };

  const handleUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    if (!files.length) return;
    try {
      const created = await createReferenceImages(files);
      setReferenceImages((current) => [...current, ...created]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      event.target.value = "";
    }
  };

  const providerDescription =
    llmProvider?.description ?? "Character-aware content planning";

  return (
    <div className="h-full overflow-y-auto bg-neutral-950 text-neutral-100">
      <div className="border-b border-white/10 bg-linear-to-br from-neutral-950 via-[#101826] to-[#160d19]">
        <div className="mx-auto max-w-7xl px-6 py-8 lg:px-10 lg:py-10">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.24 }}
            className="grid gap-6 lg:grid-cols-[1.25fr_0.75fr]"
          >
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.32em] text-blue-300/85">
                Character Media Desk
              </p>
              <h1
                className="mt-3 text-4xl leading-none text-white sm:text-5xl"
                style={EDITORIAL_STYLE}
              >
                Post Creator
              </h1>
              <p className="mt-4 max-w-2xl text-sm leading-6 text-neutral-300">
                Give the agent a character, a task, and references. It decides
                the intent, shapes the idea, and returns a production-ready post
                pack with caption, storyboard, and asset prompts.
              </p>
            </div>

            <div
              className="grid gap-3 border border-white/10 bg-[#10131A] p-4"
              style={PANEL_STYLE}
            >
              <StatCard
                title="Intent"
                body="Understands whether the request is a reel, still, carousel, or teaser before planning anything else."
              />
              <StatCard
                title="Consistency"
                body="Uses the saved character persona, preferred voice model, and your direct overrides in one plan."
              />
              <StatCard
                title="Output"
                body="Returns caption copy, voiceover, shot beats, and generation-ready prompts for the next step."
              />
            </div>
          </motion.div>
        </div>
      </div>

      <div className="mx-auto grid max-w-7xl gap-6 px-6 py-6 lg:grid-cols-[420px_minmax(0,1fr)] lg:px-10 lg:py-8">
        <section
          className="h-fit border border-white/10 bg-[#10131A] p-5 lg:sticky lg:top-6"
          style={PANEL_STYLE}
        >
          <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-rose-300/85">
                Setup
              </p>
              <h2 className="mt-2 text-2xl text-white" style={EDITORIAL_STYLE}>
                Build the brief
              </h2>
            </div>
            <WandSparkles className="h-5 w-5 text-blue-300" />
          </div>

          <div className="mt-5 space-y-4">
            <Field label="Character">
              <select
                value={form.characterId}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    characterId: event.target.value,
                  }))
                }
                className={inputClassName()}
              >
                <option value="">Choose a character</option>
                {characters.map((character) => (
                  <option key={character.id} value={character.id}>
                    {character.input.name}
                  </option>
                ))}
              </select>
              {loadingCharacters && (
                <p className="mt-2 text-xs text-neutral-400">
                  Loading characters…
                </p>
              )}
            </Field>

            {selectedCharacter && (
              <div className="border border-white/10 bg-[#171B23] p-3 text-sm">
                <p className="font-semibold text-white">
                  {selectedCharacter.input.name}
                </p>
                <p className="mt-1 text-neutral-300">
                  {selectedCharacter.input.concept}
                </p>
                <p className="mt-2 text-xs uppercase tracking-[0.18em] text-rose-300/85">
                  {selectedCharacter.input.visualStyle}
                </p>
              </div>
            )}

            <Field label="Deliverable">
              <select
                value={form.deliverable}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    deliverable: event.target.value,
                  }))
                }
                className={inputClassName()}
              >
                {DELIVERABLE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Task">
              <textarea
                value={form.task}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    task: event.target.value,
                  }))
                }
                rows={5}
                placeholder="Example: Create an Instagram reel that introduces Tara as a metropolitan fashion muse walking through blue-hour Mumbai with a soft spoken voiceover."
                className={inputClassName()}
              />
            </Field>

            <Field label="Objective">
              <input
                value={form.objective}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    objective: event.target.value,
                  }))
                }
                placeholder="Launch a teaser, drive saves, hint at a campaign arc"
                className={inputClassName()}
              />
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Channels">
                <input
                  value={form.channels}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      channels: event.target.value,
                    }))
                  }
                  placeholder="instagram, reels, shorts"
                  className={inputClassName()}
                />
              </Field>
              <Field label="Voice Model">
                <input
                  value={form.voiceModel}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      voiceModel: event.target.value,
                    }))
                  }
                  placeholder="alloy-soft, narrator-female-01"
                  className={inputClassName()}
                />
              </Field>
            </div>

            <Field label="Persona Override">
              <textarea
                value={form.personaOverride}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    personaOverride: event.target.value,
                  }))
                }
                rows={3}
                placeholder="Optional: sharpen the tone for this one post without changing the base character."
                className={inputClassName()}
              />
            </Field>

            <Field label="Reference URLs">
              <textarea
                value={form.referenceUrls}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    referenceUrls: event.target.value,
                  }))
                }
                rows={4}
                placeholder="Paste one URL per line or comma-separated links"
                className={inputClassName()}
              />
            </Field>

            <Field label="Reference Notes">
              <textarea
                value={form.referenceNotes}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    referenceNotes: event.target.value,
                  }))
                }
                rows={4}
                placeholder="Describe what matters in your references: wardrobe, framing, lighting, pacing, voice style."
                className={inputClassName()}
              />
            </Field>

            <Field label="Reference Images">
              <label className="flex cursor-pointer items-center justify-center gap-2 border border-dashed border-white/15 bg-[#171B23] px-3 py-4 text-sm font-medium text-neutral-200 transition-colors hover:bg-[#1B2130]">
                <Upload className="h-4 w-4" />
                Upload character or style images
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={handleUpload}
                />
              </label>

              {referenceImages.length > 0 && (
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {referenceImages.map((image) => (
                    <div
                      key={image.id}
                      className="relative border border-white/10 bg-[#171B23] p-2"
                    >
                      <img
                        src={image.dataUrl}
                        alt={image.name}
                        className="h-24 w-full object-cover"
                      />
                      <p className="mt-2 line-clamp-2 text-[11px] font-medium text-neutral-300">
                        {image.name}
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          setReferenceImages((current) =>
                            current.filter((entry) => entry.id !== image.id),
                          )
                        }
                        className="absolute right-1 top-1 border border-white/10 bg-[#0D1016] p-1 text-neutral-200"
                        aria-label={`Remove ${image.name}`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="LLM Provider">
                <select
                  value={form.llmProviderId}
                  onChange={(event) => {
                    const providerId = event.target.value;
                    const provider =
                      llmProviderCatalog.providers.find(
                        (candidate) => candidate.id === providerId,
                      ) ?? llmProviderCatalog.providers[0];
                    setForm((current) => ({
                      ...current,
                      llmProviderId: providerId,
                      llmModelId: provider?.models[0]?.id ?? "",
                    }));
                  }}
                  className={inputClassName()}
                >
                  {llmProviderCatalog.providers.map((provider) => (
                    <option key={provider.id} value={provider.id}>
                      {provider.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Model">
                <select
                  value={form.llmModelId}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      llmModelId: event.target.value,
                    }))
                  }
                  className={inputClassName()}
                >
                  {llmModels.map((model) => (
                    <option key={model.id} value={model.id}>
                      {model.label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            <div className="border border-blue-500/25 bg-blue-500/10 p-3 text-xs text-blue-200">
              <p className="font-semibold uppercase tracking-[0.16em]">
                Planner runtime
              </p>
              <p className="mt-1">{providerDescription}</p>
              <p className="mt-1">
                Uses your saved provider key from Settings when available,
                otherwise the backend environment key.
              </p>
            </div>

            {error && (
              <div className="border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">
                {error}
              </div>
            )}

            <button
              type="button"
              onClick={handlePlan}
              disabled={planning}
              className="flex w-full items-center justify-center gap-2 border border-white/10 bg-linear-to-r from-blue-500 to-rose-500 px-4 py-3 text-sm font-semibold uppercase tracking-[0.16em] text-white disabled:cursor-not-allowed disabled:opacity-60"
              style={BUTTON_STYLE}
            >
              {planning ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              Create post plan
            </button>
          </div>
        </section>

        <section className="min-w-0 space-y-5">
          {!planResult && (
            <div
              className="border border-white/10 bg-[#10131A] p-6"
              style={PANEL_STYLE}
            >
              <div className="flex items-center gap-3 text-blue-300">
                <Newspaper className="h-5 w-5" />
                <p className="text-[11px] font-semibold uppercase tracking-[0.28em]">
                  Ready for planning
                </p>
              </div>
              <h2 className="mt-4 text-3xl text-white" style={EDITORIAL_STYLE}>
                The result shows up here as a production pack.
              </h2>
              <div className="mt-6 grid gap-4 md:grid-cols-3">
                <PreviewBlock
                  title="Caption"
                  body="A platform-ready caption plus hashtags aligned to the character voice."
                />
                <PreviewBlock
                  title="Storyboard"
                  body="Hook, beat order, on-screen text, and voiceover lines for each shot."
                />
                <PreviewBlock
                  title="Asset Prompts"
                  body="Generation-ready prompts for image, reel, speech, or soundtrack tasks."
                />
              </div>
            </div>
          )}

          {planResult && (
            <>
              <motion.div
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.24 }}
                className="grid gap-5 xl:grid-cols-[1.15fr_0.85fr]"
              >
                <PlanCard title="Creative Direction" kicker="Plan overview">
                  <h2
                    className="text-4xl leading-none text-white"
                    style={EDITORIAL_STYLE}
                  >
                    {planResult.plan.conceptTitle}
                  </h2>
                  <div className="mt-5 grid gap-4 md:grid-cols-2">
                    <PlanStat
                      label="Intent"
                      value={planResult.plan.userIntent}
                    />
                    <PlanStat
                      label="Recommended format"
                      value={planResult.plan.recommendedFormat}
                    />
                    <PlanStat
                      label="Audience"
                      value={planResult.plan.audience}
                    />
                    <PlanStat label="Hook" value={planResult.plan.hook} />
                  </div>
                  <div className="mt-5 border-t border-white/10 pt-4 text-sm leading-6 text-neutral-300">
                    {planResult.plan.creativeDirection}
                  </div>
                </PlanCard>

                <PlanCard title="Copy Pack" kicker="Caption + voice">
                  <CopyBlock
                    title="Caption"
                    value={planResult.plan.caption}
                    copied={copiedBlock === "caption"}
                    onCopy={async () => {
                      await copyText(planResult.plan.caption);
                      setCopiedBlock("caption");
                    }}
                  />
                  <div className="mt-4 flex flex-wrap gap-2">
                    {planResult.plan.hashtags.map((tag) => (
                      <span
                        key={tag}
                        className="border border-white/10 bg-[#171B23] px-2 py-1 text-xs font-medium text-rose-200"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                  {planResult.plan.voiceoverScript && (
                    <div className="mt-5 border-t border-white/10 pt-4">
                      <CopyBlock
                        title="Voiceover Script"
                        value={planResult.plan.voiceoverScript}
                        copied={copiedBlock === "voiceover"}
                        onCopy={async () => {
                          await copyText(planResult.plan.voiceoverScript || "");
                          setCopiedBlock("voiceover");
                        }}
                      />
                    </div>
                  )}
                </PlanCard>
              </motion.div>

              <motion.div
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.24, delay: 0.04 }}
                className="grid gap-5 xl:grid-cols-[1fr_1fr]"
              >
                <PlanCard title="Storyboard" kicker="Shot beats">
                  <div className="space-y-4">
                    {planResult.plan.storyboard.map((beat) => (
                      <article
                        key={`${beat.order}-${beat.title}`}
                        className="border border-white/10 bg-[#171B23] p-4"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-rose-300/85">
                              Beat {beat.order}
                            </p>
                            <h3
                              className="mt-1 text-xl text-white"
                              style={EDITORIAL_STYLE}
                            >
                              {beat.title}
                            </h3>
                          </div>
                          {beat.onScreenText && (
                            <span className="max-w-[12rem] border border-blue-500/30 bg-blue-500/10 px-2 py-1 text-right text-[11px] font-medium text-blue-200">
                              {beat.onScreenText}
                            </span>
                          )}
                        </div>
                        <p className="mt-3 text-sm leading-6 text-neutral-300">
                          {beat.beat}
                        </p>
                        <p className="mt-3 border-t border-white/10 pt-3 text-sm text-neutral-100">
                          {beat.visualDirection}
                        </p>
                        {beat.voiceoverLine && (
                          <p className="mt-3 text-xs uppercase tracking-[0.18em] text-rose-300/85">
                            Voiceover: {beat.voiceoverLine}
                          </p>
                        )}
                      </article>
                    ))}
                  </div>
                </PlanCard>

                <PlanCard
                  title="Reference Strategy"
                  kicker="How to use the refs"
                >
                  <div className="space-y-3">
                    {planResult.plan.referenceStrategy.map((item) => (
                      <div
                        key={item}
                        className="flex items-start gap-3 border border-white/10 bg-[#171B23] p-3 text-sm text-neutral-300"
                      >
                        <Link2 className="mt-0.5 h-4 w-4 shrink-0 text-blue-300" />
                        <p>{item}</p>
                      </div>
                    ))}
                    <div className="grid gap-4 md:grid-cols-2">
                      <ListCard
                        title="Production checklist"
                        items={planResult.plan.productionChecklist}
                      />
                      <ListCard
                        title="Next actions"
                        items={planResult.plan.nextActions}
                      />
                    </div>
                  </div>
                </PlanCard>
              </motion.div>

              <motion.div
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.24, delay: 0.08 }}
              >
                <PlanCard
                  title="Asset Prompts"
                  kicker="Generation-ready output"
                >
                  <div className="grid gap-4 lg:grid-cols-2">
                    {planResult.plan.assetPrompts.map((prompt, index) => {
                      const serviceStyle = SERVICE_STYLES[prompt.service];
                      const ServiceIcon = serviceStyle.icon;
                      return (
                        <article
                          key={`${prompt.label}-${index}`}
                          className="border border-white/10 bg-[#171B23] p-4"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.22em] text-rose-300/85">
                                <ServiceIcon className="h-4 w-4" />
                                {serviceStyle.label}
                              </div>
                              <h3
                                className="mt-2 text-2xl text-white"
                                style={EDITORIAL_STYLE}
                              >
                                {prompt.label}
                              </h3>
                              <p className="mt-1 text-xs uppercase tracking-[0.18em] text-neutral-400">
                                {prompt.generationType}
                                {prompt.aspectRatio
                                  ? ` · ${prompt.aspectRatio}`
                                  : ""}
                                {prompt.durationSec
                                  ? ` · ${prompt.durationSec}s`
                                  : ""}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={async () => {
                                await copyText(prompt.prompt);
                                setCopiedBlock(`asset-${index}`);
                              }}
                              className="flex items-center gap-1 border border-white/10 bg-[#0D1016] px-2 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-neutral-200"
                            >
                              <Copy className="h-3 w-3" />
                              {copiedBlock === `asset-${index}`
                                ? "Copied"
                                : "Copy"}
                            </button>
                          </div>
                          <p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-neutral-300">
                            {prompt.prompt}
                          </p>
                          {prompt.notes && (
                            <p className="mt-4 border-t border-white/10 pt-3 text-xs uppercase tracking-[0.16em] text-blue-200">
                              {prompt.notes}
                            </p>
                          )}
                        </article>
                      );
                    })}
                  </div>
                </PlanCard>
              </motion.div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-2 block text-[11px] font-semibold uppercase tracking-[0.22em] text-rose-300/85">
        {label}
      </span>
      {children}
    </label>
  );
}

function StatCard({ title, body }: { title: string; body: string }) {
  return (
    <div className="border border-white/10 bg-[#171B23] p-3">
      <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-blue-300/85">
        {title}
      </p>
      <p className="mt-2 text-sm leading-6 text-neutral-300">{body}</p>
    </div>
  );
}

function PreviewBlock({ title, body }: { title: string; body: string }) {
  return (
    <div className="border border-white/10 bg-[#171B23] p-4">
      <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-blue-300/85">
        {title}
      </p>
      <p className="mt-2 text-sm leading-6 text-neutral-300">{body}</p>
    </div>
  );
}

function PlanCard({
  title,
  kicker,
  children,
}: {
  title: string;
  kicker: string;
  children: React.ReactNode;
}) {
  return (
    <section
      className="border border-white/10 bg-[#10131A] p-5"
      style={PANEL_STYLE}
    >
      <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-blue-300/85">
        {kicker}
      </p>
      <h2 className="mt-2 text-2xl text-white" style={EDITORIAL_STYLE}>
        {title}
      </h2>
      <div className="mt-5">{children}</div>
    </section>
  );
}

function PlanStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="border border-white/10 bg-[#171B23] p-3">
      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-rose-300/85">
        {label}
      </p>
      <p className="mt-2 text-sm leading-6 text-neutral-100">{value}</p>
    </div>
  );
}

function CopyBlock({
  title,
  value,
  copied,
  onCopy,
}: {
  title: string;
  value: string;
  copied: boolean;
  onCopy: () => Promise<void>;
}) {
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-rose-300/85">
          {title}
        </p>
        <button
          type="button"
          onClick={onCopy}
          className="flex items-center gap-1 border border-white/10 bg-[#171B23] px-2 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-neutral-200"
        >
          <Copy className="h-3 w-3" />
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-neutral-300">
        {value}
      </p>
    </div>
  );
}

function ListCard({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="border border-white/10 bg-[#0D1016] p-4">
      <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-rose-300/85">
        {title}
      </p>
      <div className="mt-3 space-y-2">
        {items.map((item) => (
          <div
            key={item}
            className="border border-white/10 bg-[#171B23] p-3 text-sm text-neutral-300"
          >
            {item}
          </div>
        ))}
      </div>
    </div>
  );
}
