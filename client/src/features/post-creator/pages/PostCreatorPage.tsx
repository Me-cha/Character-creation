import {
  AssistantRuntimeProvider,
  AuiIf,
  ComposerPrimitive,
  MessagePrimitive,
  ThreadListItemPrimitive,
  ThreadListPrimitive,
  ThreadPrimitive,
  getExternalStoreMessages,
  useAuiState,
  useExternalMessageConverter,
  useExternalStoreRuntime,
  type AppendMessage,
  type ExternalStoreThreadListAdapter,
  type ThreadMessageLike,
} from "@assistant-ui/react";
import {
  ArrowUpRight,
  Bot,
  Boxes,
  CalendarClock,
  CheckCheck,
  ChevronRight,
  CircleDot,
  Clapperboard,
  FileImage,
  History,
  Image,
  Layers3,
  Loader2,
  MessageSquare,
  PanelLeft,
  PlayCircle,
  Plus,
  SendHorizontal,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  User2,
  WandSparkles,
  X,
} from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  charactersApi,
  type CharacterRecord,
} from "../../../api/characters.ts";
import type {
  PostAgentArtifact,
  PostCreationPlan,
  PostCreatorChatMessage,
  PostCreatorChatSessionResponse,
  PostCreatorChatSessionSummary,
} from "../../../api/postCreator.ts";
import llmProviders from "../../../config/providers/llmProviders.json";
import { PostPackageCard } from "../components/AgentEventTimeline.tsx";
import {
  AgentRunPanel,
  type AgentRunPanelHandle,
} from "../components/AgentRunPanel.tsx";
import { postCreatorService } from "../services/postCreatorService.ts";

function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

function formatDeliverable(value: string): string {
  return value
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function formatRelativeTime(value?: string | null): string {
  if (!value) {
    return "Just now";
  }

  const time = new Date(value).getTime();
  if (!Number.isFinite(time)) {
    return "Just now";
  }

  const diffMs = Date.now() - time;
  const diffMinutes = Math.max(0, Math.round(diffMs / 60000));
  if (diffMinutes < 1) {
    return "Just now";
  }
  if (diffMinutes < 60) {
    return `${diffMinutes}m ago`;
  }
  const diffHours = Math.round(diffMinutes / 60);
  if (diffHours < 24) {
    return `${diffHours}h ago`;
  }
  const diffDays = Math.round(diffHours / 24);
  return `${diffDays}d ago`;
}

function statusTone(status?: string | null): string {
  switch (status) {
    case "running":
      return "border-cyan-300/25 bg-cyan-300/10 text-cyan-100";
    case "awaiting_confirmation":
    case "awaiting_user":
      return "border-amber-300/25 bg-amber-300/10 text-amber-100";
    case "completed":
      return "border-emerald-300/25 bg-emerald-300/10 text-emerald-100";
    case "failed":
      return "border-rose-300/25 bg-rose-300/10 text-rose-100";
    case "canceled":
      return "border-neutral-300/20 bg-neutral-300/10 text-neutral-300";
    default:
      return "border-white/10 bg-white/5 text-neutral-300";
  }
}

function agentModels(): {
  id: string;
  label: string;
  defaultForUseCases?: string[];
  supportsTools?: boolean;
  supportsUseCases?: string[];
}[] {
  const provider = (llmProviders.providers ?? []).find(
    (item) => item.id === "openrouter",
  );
  const models = (provider?.models ?? []) as Array<{
    id: string;
    label: string;
    defaultForUseCases?: string[];
    supportsTools?: boolean;
    supportsUseCases?: string[];
  }>;

  return models.filter(
    (model) =>
      model.supportsTools &&
      (model.supportsUseCases ?? []).includes("post-creator-agent"),
  );
}

function defaultAgentModel(): string {
  const models = agentModels();
  const preferred = models.find((model) =>
    (model.defaultForUseCases ?? []).includes("post-creator-agent"),
  );
  return preferred?.id ?? models[0]?.id ?? "xiaomi/mimo-v2-omni";
}

function readThreadText(message: {
  content: readonly { type: string; text?: string }[];
}): string {
  return message.content
    .flatMap((part) => {
      if (part.type !== "text" || typeof part.text !== "string") {
        return [] as string[];
      }

      return [part.text];
    })
    .join("\n\n")
    .trim();
}

function firstExternalStoreMessage(
  message: Parameters<typeof getExternalStoreMessages>[0],
): PostCreatorChatMessage | undefined {
  try {
    for (const item of getExternalStoreMessages<PostCreatorChatMessage>(
      message,
    )) {
      return item;
    }
  } catch {
    return undefined;
  }

  return undefined;
}

function isFreeformAskUserChoice(choice: string): boolean {
  const normalized = choice.trim().toLowerCase().replace(/\s+/g, "");
  return normalized === "other" || normalized.includes("specify");
}

function convertChatMessage(
  message: PostCreatorChatMessage,
): ThreadMessageLike {
  return {
    id: message.id,
    role: message.role,
    createdAt: new Date(message.createdAt),
    content: [
      {
        type: "text",
        text:
          message.text ||
          (message.kind === "package"
            ? "Final package ready."
            : message.kind === "plan"
              ? "Post plan ready."
              : ""),
      },
    ],
  };
}

function createOptimisticUserMessage(content: string): PostCreatorChatMessage {
  return {
    id: `optimistic-${crypto.randomUUID()}`,
    role: "user",
    kind: "text",
    text: content,
    createdAt: new Date().toISOString(),
  };
}

function extractTextContent(message: AppendMessage): string {
  return message.content
    .flatMap((part) => {
      if (part.type !== "text") {
        return [] as string[];
      }

      return [part.text];
    })
    .join("\n\n")
    .trim();
}

function LlmModelSelect({
  value,
  models,
  disabled,
  onChange,
}: {
  value: string;
  models: { id: string; label: string }[];
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <label className="inline-flex h-9 min-w-0 items-center gap-2 rounded-full border border-white/10 bg-[#0b1018] px-3 text-xs text-neutral-300 shadow-inner shadow-black/25 transition focus-within:border-cyan-300/40 focus-within:text-cyan-100">
      <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-cyan-200/80" />
      <span className="whitespace-nowrap text-neutral-500">Model</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        className="min-w-0 max-w-44 bg-transparent pr-5 text-xs text-neutral-100 outline-none disabled:opacity-60"
      >
        {models.map((model) => (
          <option key={model.id} value={model.id}>
            {model.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function CharacterComposerSelect({
  value,
  characters,
  disabled,
  onChange,
}: {
  value: string;
  characters: CharacterRecord[];
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <label className="inline-flex h-9 min-w-0 items-center gap-2 rounded-full border border-white/10 bg-[#0b1018] px-3 text-xs text-neutral-300 shadow-inner shadow-black/25 transition focus-within:border-emerald-300/40 focus-within:text-emerald-100">
      <User2 className="h-3.5 w-3.5 shrink-0 text-emerald-200/80" />
      <span className="whitespace-nowrap text-neutral-500">Character</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        className="min-w-0 max-w-40 bg-transparent pr-5 text-xs text-neutral-100 outline-none disabled:opacity-60"
      >
        <option value="">Optional</option>
        {characters.map((character) => (
          <option key={character.id} value={character.id}>
            {character.input.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function PlanCard({
  message,
  plan,
}: {
  message: PostCreatorChatMessage;
  plan: PostCreationPlan;
}) {
  return (
    <div className="min-w-0 flex-1 overflow-hidden rounded-[28px] border border-emerald-300/15 bg-[#0e1517]/95 shadow-[0_24px_90px_rgba(0,0,0,0.32)] ring-1 ring-white/5">
      <div className="border-b border-white/8 bg-emerald-300/7 px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-2 text-[11px] uppercase tracking-[0.24em] text-emerald-200">
            <Sparkles className="h-3.5 w-3.5" />
            Plan Render
          </div>
          <span className="rounded-full border border-emerald-300/20 px-3 py-1 text-[11px] text-emerald-100/85">
            {plan.recommendedFormat}
          </span>
        </div>
      </div>
      <div className="space-y-5 p-4 sm:p-5">
        <div className="grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
          <div>
            <div className="text-xl font-medium text-white">
              {plan.conceptTitle}
            </div>
            <div className="mt-1 text-sm text-neutral-400">
              {plan.recommendedFormat} for {plan.audience}
            </div>
            <div className="mt-4 rounded-2xl border border-white/8 bg-black/18 p-4 text-sm leading-7 text-neutral-100">
              {message.text}
            </div>
          </div>
          <div className="grid gap-3">
            <div className="rounded-2xl border border-cyan-300/12 bg-cyan-300/6 p-4">
              <div className="mb-2 inline-flex items-center gap-2 text-[11px] uppercase tracking-[0.22em] text-cyan-200/90">
                <PlayCircle className="h-3.5 w-3.5" />
                Hook
              </div>
              <div className="text-sm leading-7 text-cyan-50">{plan.hook}</div>
            </div>
            <div className="rounded-2xl border border-amber-300/12 bg-amber-300/6 p-4">
              <div className="mb-2 inline-flex items-center gap-2 text-[11px] uppercase tracking-[0.22em] text-amber-200/90">
                <WandSparkles className="h-3.5 w-3.5" />
                Creative
              </div>
              <div className="text-sm leading-7 text-amber-50/90">
                {plan.creativeDirection}
              </div>
            </div>
          </div>
        </div>

        <details
          className="rounded-2xl border border-white/8 bg-black/18 p-4"
          open
        >
          <summary className="cursor-pointer text-[11px] uppercase tracking-[0.24em] text-neutral-500">
            Caption
          </summary>
          <div className="mt-3 whitespace-pre-wrap text-sm leading-7 text-neutral-100">
            {plan.caption}
          </div>
          {plan.voiceoverScript ? (
            <div className="mt-4 border-t border-white/10 pt-4">
              <div className="text-[11px] uppercase tracking-[0.24em] text-neutral-500">
                Voiceover
              </div>
              <div className="mt-2 whitespace-pre-wrap text-sm leading-7 text-neutral-100">
                {plan.voiceoverScript}
              </div>
            </div>
          ) : null}
        </details>
        <details className="rounded-2xl border border-white/8 bg-black/18 p-4">
          <summary className="cursor-pointer text-[11px] uppercase tracking-[0.24em] text-neutral-500">
            Storyboard
          </summary>
          <div className="mt-3 space-y-3">
            {plan.storyboard.map((beat) => (
              <div
                key={beat.order}
                className="rounded-2xl border border-white/8 bg-white/4 p-3"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="text-sm text-white">{beat.title}</div>
                  <div className="text-[11px] uppercase tracking-[0.2em] text-neutral-500">
                    Beat {beat.order}
                  </div>
                </div>
                <div className="mt-2 text-sm leading-7 text-neutral-100">
                  {beat.beat}
                </div>
                <div className="mt-2 text-xs leading-6 text-neutral-400">
                  Visual: {beat.visualDirection}
                </div>
                {beat.onScreenText ? (
                  <div className="mt-1 text-xs leading-6 text-neutral-400">
                    On-screen text: {beat.onScreenText}
                  </div>
                ) : null}
                {beat.voiceoverLine ? (
                  <div className="mt-1 text-xs leading-6 text-neutral-400">
                    Voiceover line: {beat.voiceoverLine}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </details>
        <details className="rounded-2xl border border-white/8 bg-black/18 p-4">
          <summary className="cursor-pointer text-[11px] uppercase tracking-[0.24em] text-neutral-500">
            Prompts and Execution
          </summary>
          <div className="mt-3 space-y-3">
            {plan.assetPrompts.map((asset) => (
              <div
                key={`${asset.label}-${asset.service}`}
                className="rounded-2xl border border-white/8 bg-white/4 p-3"
              >
                <div className="text-sm text-white">{asset.label}</div>
                <div className="mt-1 text-xs text-neutral-400">
                  {asset.service} • {asset.generationType}
                  {asset.aspectRatio ? ` • ${asset.aspectRatio}` : ""}
                  {asset.durationSec ? ` • ${asset.durationSec}s` : ""}
                </div>
                <div className="mt-3 whitespace-pre-wrap text-sm leading-7 text-neutral-100">
                  {asset.prompt}
                </div>
                {asset.notes ? (
                  <div className="mt-2 text-xs leading-6 text-neutral-400">
                    {asset.notes}
                  </div>
                ) : null}
              </div>
            ))}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border border-white/8 bg-white/4 p-3">
                <div className="text-[11px] uppercase tracking-[0.24em] text-neutral-500">
                  Checklist
                </div>
                <div className="mt-3 space-y-2 text-sm leading-7 text-neutral-100">
                  {plan.productionChecklist.map((item) => (
                    <div key={item}>{item}</div>
                  ))}
                </div>
              </div>
              <div className="rounded-2xl border border-white/8 bg-white/4 p-3">
                <div className="text-[11px] uppercase tracking-[0.24em] text-neutral-500">
                  Next Actions
                </div>
                <div className="mt-3 space-y-2 text-sm leading-7 text-neutral-100">
                  {plan.nextActions.map((item) => (
                    <div key={item}>{item}</div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </details>
      </div>
    </div>
  );
}

type AskUserActionContextValue = {
  activeMessageId: string | null;
  isSubmitting: boolean;
  onSelectChoice: (choice: string) => void;
};

const AskUserActionContext = createContext<AskUserActionContextValue | null>(
  null,
);

function referenceArtifactsFromMessage(
  message: PostCreatorChatMessage,
): PostAgentArtifact[] {
  const metadata = message.metadata ?? {};
  const rawArtifacts = Array.isArray(metadata.referenceArtifacts)
    ? metadata.referenceArtifacts
    : [];
  const artifacts = rawArtifacts
    .map((item) => {
      if (!item || typeof item !== "object") {
        return null;
      }
      const record = item as Record<string, unknown>;
      const url = typeof record.url === "string" ? record.url : "";
      const kind =
        record.kind === "video" || record.kind === "audio"
          ? record.kind
          : "image";
      return url ? ({ kind, url } satisfies PostAgentArtifact) : null;
    })
    .filter((item): item is PostAgentArtifact => Boolean(item));

  if (artifacts.length > 0) {
    return artifacts;
  }

  const urls = Array.isArray(metadata.referenceUrls)
    ? metadata.referenceUrls
    : [];
  return urls
    .filter((url): url is string => typeof url === "string" && url.length > 0)
    .map((url) => {
      const clean = url.split("?", 1)[0].toLowerCase();
      const kind: PostAgentArtifact["kind"] = clean.match(/\.(mp4|webm|mov)$/)
        ? "video"
        : clean.match(/\.(mp3|wav|flac|aac|ogg|opus)$/)
          ? "audio"
          : "image";
      return { kind, url };
    });
}

function AskUserCard({
  message,
  prompt,
}: {
  message: PostCreatorChatMessage;
  prompt: NonNullable<PostCreatorChatMessage["askUser"]>;
}) {
  const actions = useContext(AskUserActionContext);
  const isActive = actions?.activeMessageId === message.id;
  const isSubmitting = actions?.isSubmitting ?? false;
  const referenceArtifacts = referenceArtifactsFromMessage(message).slice(0, 6);

  return (
    <div className="min-w-0 flex-1 rounded-2xl border border-cyan-300/18 bg-cyan-300/8 p-4 shadow-[0_16px_54px_rgba(0,0,0,0.24)]">
      <div className="mb-2 flex items-center gap-2 text-[11px] uppercase tracking-[0.24em] text-cyan-200">
        <MessageSquare className="h-3.5 w-3.5" />
        Clarify Direction
      </div>
      <div className="text-sm leading-7 text-cyan-50">{prompt.question}</div>
      {prompt.context ? (
        <div className="mt-3 rounded-2xl border border-cyan-300/15 bg-black/15 px-3 py-2 text-xs leading-6 text-cyan-100/75">
          {prompt.context}
        </div>
      ) : null}
      {referenceArtifacts.length > 0 ? (
        <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-4">
          {referenceArtifacts.map((artifact, index) => (
            <a
              key={`${artifact.url}-${index}`}
              href={artifact.url}
              target="_blank"
              rel="noreferrer"
              className="group relative aspect-square overflow-hidden rounded-xl border border-cyan-200/15 bg-black/35"
              title="Open reference media"
            >
              {artifact.kind === "video" ? (
                <video
                  src={artifact.url}
                  muted
                  playsInline
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                />
              ) : artifact.kind === "audio" ? (
                <div className="flex h-full w-full items-center justify-center text-[11px] uppercase tracking-[0.18em] text-cyan-100/70">
                  Audio
                </div>
              ) : (
                <img
                  src={artifact.thumbnailUrl || artifact.url}
                  alt="Reference"
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                />
              )}
            </a>
          ))}
        </div>
      ) : null}
      {prompt.choices.length > 0 ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {prompt.choices.map((choice) => (
            <button
              key={choice}
              type="button"
              onClick={() => actions?.onSelectChoice(choice)}
              disabled={!isActive || isSubmitting}
              className="rounded-full border border-cyan-300/20 bg-white/6 px-3 py-2 text-left text-sm text-cyan-50 transition hover:bg-white/12 disabled:cursor-not-allowed disabled:opacity-55"
            >
              {choice}
            </button>
          ))}
        </div>
      ) : null}
      <div className="mt-4 text-xs leading-6 text-cyan-100/70">
        {isActive
          ? "Choose an option or reply in chat with your own wording."
          : "This question is no longer waiting for input, but you can still review it here."}
      </div>
    </div>
  );
}

function UserMessageView() {
  const message = useAuiState((state) => state.message);
  const source = firstExternalStoreMessage(message);
  const text = source?.text || readThreadText(message);

  return (
    <MessagePrimitive.Root className="flex justify-end">
      <div className="max-w-[min(680px,88%)] px-1 py-2 text-right text-sm leading-7 text-neutral-50 sm:px-2">
        <div className="mb-1 flex items-center justify-end gap-2 text-[11px] uppercase tracking-[0.22em] text-cyan-100/55">
          <User2 className="h-3.5 w-3.5" />
          You
        </div>
        <div className="whitespace-pre-wrap text-neutral-100">{text}</div>
      </div>
    </MessagePrimitive.Root>
  );
}

function AssistantMessageView() {
  const message = useAuiState((state) => state.message);
  const source = firstExternalStoreMessage(message);
  const text =
    source?.text || readThreadText(message) || "Working on your post...";
  const isRunning = message.status.type === "running";

  if (source?.kind === "plan" && source.plan) {
    return (
      <MessagePrimitive.Root className="flex w-full gap-3">
        <div className="mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl border border-emerald-300/25 bg-emerald-300/10 text-emerald-200 shadow-inner shadow-white/5">
          <Sparkles className="h-4 w-4" />
        </div>
        <PlanCard message={source} plan={source.plan} />
      </MessagePrimitive.Root>
    );
  }

  if (source?.kind === "package" && source.postPackage) {
    return (
      <MessagePrimitive.Root className="flex w-full gap-3">
        <div className="mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl border border-violet-300/20 bg-violet-300/10 text-violet-100 shadow-inner shadow-white/5">
          <Bot className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1 overflow-hidden rounded-[26px] border border-violet-300/15 bg-[#111019]/95 p-4 shadow-[0_24px_90px_rgba(0,0,0,0.32)] sm:p-5">
          <div className="mb-3 flex items-center gap-2 text-[11px] uppercase tracking-[0.24em] text-violet-200/85">
            <Boxes className="h-3.5 w-3.5" />
            Package Render
          </div>
          <PostPackageCard postPackage={source.postPackage} />
        </div>
      </MessagePrimitive.Root>
    );
  }

  if (source?.kind === "ask_user" && source.askUser) {
    return (
      <MessagePrimitive.Root className="flex w-full gap-3">
        <div className="mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl border border-cyan-300/25 bg-cyan-300/10 text-cyan-200 shadow-inner shadow-white/5">
          <MessageSquare className="h-4 w-4" />
        </div>
        <AskUserCard message={source} prompt={source.askUser} />
      </MessagePrimitive.Root>
    );
  }

  return (
    <MessagePrimitive.Root className="flex w-full gap-3">
      <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-neutral-300 shadow-inner shadow-white/5">
        {isRunning || source?.kind === "status" ? (
          <Loader2 className="h-4 w-4 animate-spin text-cyan-300" />
        ) : (
          <Bot className="h-4 w-4" />
        )}
      </div>
      <div className="min-w-0 flex-1 px-1 py-1.5">
        <div className="mb-1 flex items-center gap-2 text-[11px] uppercase tracking-[0.22em] text-neutral-500">
          {source?.kind === "status" || isRunning ? "Workflow" : "Agent"}
        </div>
        <div
          className={cx(
            "whitespace-pre-wrap text-[15px] leading-7",
            source?.kind === "status" || isRunning
              ? "text-neutral-400"
              : "text-neutral-100",
          )}
        >
          {text}
        </div>
      </div>
    </MessagePrimitive.Root>
  );
}

function HistoryThreadItem({
  summariesById,
}: {
  summariesById: Map<string, PostCreatorChatSessionSummary>;
}) {
  const threadListItem = useAuiState((state) => state.threadListItem);
  const summary = threadListItem.remoteId
    ? summariesById.get(threadListItem.remoteId)
    : undefined;

  return (
    <ThreadListItemPrimitive.Root className="group/item relative block rounded-2xl text-neutral-300 transition-colors hover:bg-white/5 data-[active=true]:bg-white/8 data-[active=true]:text-neutral-100">
      <ThreadListItemPrimitive.Trigger className="group flex w-full items-start gap-3 rounded-2xl px-3 py-3 pr-10 text-left">
        <span
          className={cx(
            "mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border",
            statusTone(summary?.status),
          )}
        >
          <MessageSquare className="h-3.5 w-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm leading-5">
            {summary?.title || threadListItem.title || "New chat"}
          </div>
          <div className="mt-1 flex items-center gap-2 text-[10px] uppercase tracking-[0.16em] text-neutral-500">
            {summary?.characterName ? (
              <span className="truncate">{summary.characterName}</span>
            ) : null}
            <span>{summary?.status || threadListItem.status}</span>
          </div>
          <div className="mt-1 truncate text-xs text-neutral-500">
            {summary?.preview || formatRelativeTime(summary?.updatedAt)}
          </div>
        </div>
      </ThreadListItemPrimitive.Trigger>
      <ThreadListItemPrimitive.Delete
        className="absolute right-2 top-3 inline-flex h-7 w-7 items-center justify-center rounded-full text-neutral-500 opacity-0 transition-opacity hover:bg-rose-500/10 hover:text-rose-200 group-hover/item:opacity-100 focus-visible:opacity-100"
        aria-label={`Delete chat ${summary?.title || threadListItem.title || "New chat"}`}
      >
        <Trash2 className="h-3.5 w-3.5" />
      </ThreadListItemPrimitive.Delete>
    </ThreadListItemPrimitive.Root>
  );
}

function ConfirmationCard({
  session,
  confirming,
  onConfirm,
  onRefine,
}: {
  session: PostCreatorChatSessionResponse;
  confirming: boolean;
  onConfirm: () => void;
  onRefine: () => void;
}) {
  if (!session.draft || session.status !== "awaiting_confirmation") {
    return null;
  }

  return (
    <div className="flex w-full gap-3">
      <div className="mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl border border-cyan-300/25 bg-cyan-300/10 text-cyan-200 shadow-inner shadow-white/5">
        <CheckCheck className="h-4 w-4" />
      </div>
      <div className="min-w-0 flex-1 rounded-[26px] border border-cyan-300/20 bg-cyan-300/9 p-4 shadow-[0_20px_70px_rgba(0,0,0,0.28)] sm:p-5">
        <div className="mb-2 flex items-center gap-2 text-[11px] uppercase tracking-[0.24em] text-cyan-200">
          Awaiting Confirmation
        </div>
        <div className="text-sm leading-7 text-cyan-50">
          {session.draft.summary}
        </div>
        <div className="mt-3 flex flex-wrap gap-2 text-xs text-cyan-100/85">
          <span className="rounded-full border border-cyan-300/20 px-3 py-1">
            {formatDeliverable(session.draft.deliverable)}
          </span>
          <span className="rounded-full border border-cyan-300/20 px-3 py-1">
            {session.draft.speechEnabled ? "Speech on" : "Speech off"}
          </span>
          <span className="rounded-full border border-cyan-300/20 px-3 py-1">
            {session.draft.referenceAssetUrls.length} auto refs
          </span>
          <span className="rounded-full border border-cyan-300/20 px-3 py-1">
            {session.draft.loraUrls.length} LoRA refs
          </span>
        </div>
        <div className="mt-4 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={onConfirm}
            disabled={confirming}
            className="inline-flex items-center gap-2 rounded-full bg-cyan-200 px-4 py-2 text-sm font-medium text-slate-950 shadow-[0_12px_34px_rgba(103,232,249,0.18)] transition hover:bg-cyan-100 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {confirming ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CheckCheck className="h-4 w-4" />
            )}
            Confirm and generate
          </button>
          <button
            type="button"
            onClick={onRefine}
            className="inline-flex items-center gap-2 rounded-full border border-cyan-300/25 px-4 py-2 text-sm text-cyan-50 transition hover:bg-cyan-300/10"
          >
            Keep editing in chat
          </button>
        </div>
      </div>
    </div>
  );
}

const STARTER_PROMPTS = [
  {
    icon: Clapperboard,
    title: "Cinematic Reel",
    label: "12-second motion plan",
    prompt: "Plan a cinematic 12-second Instagram reel with a punchy hook.",
  },
  {
    icon: Layers3,
    title: "Carousel Launch",
    label: "captions and frame direction",
    prompt:
      "Create a polished Instagram carousel launch with captions and frame directions.",
  },
  {
    icon: FileImage,
    title: "Reference To Video",
    label: "use the latest image",
    prompt: "Turn the latest generated image into a short product-style reel.",
  },
] as const;

function EmptyState() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col items-center gap-4 text-center">
      <div>
        <div className="mx-auto mb-3 inline-flex h-10 w-10 items-center justify-center rounded-2xl border border-cyan-200/15 bg-cyan-200/8 text-cyan-100 shadow-inner shadow-white/5">
          <Sparkles className="h-4.5 w-4.5" />
        </div>
        <div className="text-2xl font-medium leading-8 text-white md:text-[28px] md:leading-9">
          What do you want to build today?
        </div>
        <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-neutral-500 max-[720px]:hidden">
          You can keep it short. Say something like “help me plan a cinematic
          teaser for Myra” or “write an Instagram carousel launch” and I’ll take
          it from there.
        </p>
      </div>

      <div className="grid w-full gap-3 sm:grid-cols-3">
        {STARTER_PROMPTS.map((item) => {
          const Icon = item.icon;
          return (
            <ThreadPrimitive.Suggestion
              key={item.title}
              prompt={item.prompt}
              send
              className="group flex min-h-14 items-center gap-3 rounded-[20px] border border-white/10 bg-white/5 p-3 text-left shadow-[0_18px_70px_rgba(0,0,0,0.2)] transition hover:border-cyan-200/25 hover:bg-white/8 lg:min-h-18 lg:p-4"
            >
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-white/10 bg-[#111827] text-cyan-100">
                <Icon className="h-4.5 w-4.5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-neutral-100">
                  {item.title}
                </span>
                <span className="mt-1 hidden text-xs leading-5 text-neutral-500 md:block">
                  {item.label}
                </span>
              </span>
              <ChevronRight className="h-4 w-4 text-neutral-600 transition group-hover:translate-x-0.5 group-hover:text-cyan-100" />
            </ThreadPrimitive.Suggestion>
          );
        })}
      </div>
    </div>
  );
}

function ComposerShell({
  characters,
  selectedCharacterId,
  loadingCharacters,
  loadingSession,
  llmModelId,
  models,
  sending,
  stopping,
  isSessionRunning,
  composerRef,
  onCharacterChange,
  onModelChange,
}: {
  characters: CharacterRecord[];
  selectedCharacterId: string;
  loadingCharacters: boolean;
  loadingSession: boolean;
  llmModelId: string;
  models: { id: string; label: string }[];
  sending: boolean;
  stopping: boolean;
  isSessionRunning: boolean;
  composerRef: React.RefObject<HTMLTextAreaElement | null>;
  onCharacterChange: (value: string) => void;
  onModelChange: (value: string) => void;
}) {
  const threadIsRunning = useAuiState((state) => state.thread.isRunning);

  return (
    <ComposerPrimitive.Root className="overflow-hidden rounded-3xl border border-white/10 bg-[#0d151e]/96 ring-1 ring-white/5 backdrop-blur-xl">
      <div className="px-3 pb-2.5 pt-2 sm:px-4">
        <ComposerPrimitive.Input
          ref={composerRef}
          rows={1}
          submitMode="enter"
          disabled={loadingSession || sending || isSessionRunning}
          placeholder="Say hey or describe what you want to build today..."
          className="min-h-14 w-full resize-none bg-transparent px-2 py-2 text-[15px] leading-7 text-neutral-100 outline-none placeholder:text-neutral-500 disabled:cursor-not-allowed disabled:opacity-60"
        />

        <div className="mt-1.5 flex flex-wrap items-end justify-between gap-3 border-t border-white/8 px-1 pt-2 sm:px-2">
          <div className="flex flex-wrap items-center gap-2">
            <CharacterComposerSelect
              value={selectedCharacterId}
              characters={characters}
              disabled={loadingCharacters || loadingSession || isSessionRunning}
              onChange={onCharacterChange}
            />
            <LlmModelSelect
              value={llmModelId}
              models={models}
              disabled={loadingSession || isSessionRunning}
              onChange={onModelChange}
            />
          </div>

          {threadIsRunning ? (
            <ComposerPrimitive.Cancel
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-rose-400/25 bg-rose-500/10 text-rose-200 transition hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-60"
              aria-label="Stop run"
              title="Stop run"
            >
              {stopping ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Square className="h-4 w-4" />
              )}
            </ComposerPrimitive.Cancel>
          ) : (
            <ComposerPrimitive.Send
              className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-cyan-300 text-slate-950 transition hover:bg-cyan-200 disabled:cursor-not-allowed disabled:opacity-60"
              aria-label="Send message"
              title="Send message"
            >
              {sending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <SendHorizontal className="h-4 w-4" />
              )}
            </ComposerPrimitive.Send>
          )}
        </div>
      </div>
    </ComposerPrimitive.Root>
  );
}

export function PostCreatorPage({
  sessionId = null,
  onSelectSessionRoute,
}: {
  sessionId?: string | null;
  onSelectSessionRoute: (sessionId: string | null) => void;
}) {
  const [characters, setCharacters] = useState<CharacterRecord[]>([]);
  const [selectedCharacterId, setSelectedCharacterId] = useState("");
  const [llmModelId, setLlmModelId] = useState<string>(() =>
    defaultAgentModel(),
  );
  const [session, setSession] = useState<PostCreatorChatSessionResponse | null>(
    null,
  );
  const [loadingCharacters, setLoadingCharacters] = useState(false);
  const [loadingSession, setLoadingSession] = useState(false);
  const [sending, setSending] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [agentActive, setAgentActive] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(() =>
    typeof window === "undefined"
      ? true
      : window.matchMedia("(min-width: 1024px)").matches,
  );
  const [historySessions, setHistorySessions] = useState<
    PostCreatorChatSessionSummary[]
  >([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [optimisticMessages, setOptimisticMessages] = useState<
    PostCreatorChatMessage[]
  >([]);
  const streamRef = useRef<(() => void) | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const agentPanelRef = useRef<AgentRunPanelHandle | null>(null);
  const models = useMemo(() => agentModels(), []);
  const activeSessionId = session?.id ?? sessionId ?? null;
  const selectedCharacter = useMemo(
    () =>
      characters.find((character) => character.id === selectedCharacterId) ??
      null,
    [characters, selectedCharacterId],
  );
  const summariesById = useMemo(
    () => new Map(historySessions.map((item) => [item.id, item])),
    [historySessions],
  );
  const activeAskUserMessageId = useMemo(() => {
    if (session?.status !== "awaiting_user") {
      return null;
    }

    return (
      [...(session.messages ?? [])]
        .reverse()
        .find(
          (message) =>
            message.role === "assistant" && message.kind === "ask_user",
        )?.id ?? null
    );
  }, [session?.messages, session?.status]);

  useEffect(() => {
    const loadCharacters = async () => {
      setLoadingCharacters(true);
      setError(null);

      try {
        const nextCharacters = await charactersApi.list();
        setCharacters(nextCharacters);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause));
      } finally {
        setLoadingCharacters(false);
      }
    };

    void loadCharacters();
  }, []);

  const refreshHistory = useCallback(async () => {
    setLoadingHistory(true);

    try {
      const list = await postCreatorService.listSessions();
      setHistorySessions(list);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    void refreshHistory();
  }, [refreshHistory]);

  useEffect(() => {
    if (session?.id) {
      void refreshHistory();
    }
  }, [refreshHistory, session?.id, session?.messages.length, session?.status]);

  useEffect(() => {
    streamRef.current?.();
    streamRef.current = null;
    setAgentActive(false);
    setConfirming(false);
    setError(null);
    setOptimisticMessages([]);

    if (!sessionId) {
      setSession(null);
      setLoadingSession(false);
      return;
    }

    if (session?.id === sessionId) {
      setLoadingSession(false);
      return;
    }

    let cancelled = false;
    setSession(null);
    setLoadingSession(true);

    void postCreatorService
      .getSession(sessionId)
      .then((loaded) => {
        if (cancelled) {
          return;
        }

        setSession(loaded);
        setSelectedCharacterId(loaded.characterId ?? "");
      })
      .catch((cause) => {
        if (cancelled) {
          return;
        }

        setSession(null);
        setError(cause instanceof Error ? cause.message : String(cause));
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingSession(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [session?.id, sessionId]);

  useEffect(() => {
    if (!session || session.status !== "running") {
      streamRef.current?.();
      streamRef.current = null;
      return;
    }

    if (streamRef.current) {
      return;
    }

    streamRef.current = postCreatorService.subscribeToSession(session.id, {
      onUpdate: (nextSession) => {
        setSession(nextSession);
        if (nextSession.status !== "running") {
          setAgentActive(false);
          void refreshHistory();
        }
      },
      onDone: (nextSession) => {
        setSession(nextSession);
        setConfirming(false);
        setAgentActive(false);
        void refreshHistory();
        streamRef.current = null;
      },
      onError: (message) => {
        setConfirming(false);
        setAgentActive(false);
        setError(message);
        void postCreatorService
          .getSession(session.id)
          .then((nextSession) => setSession(nextSession))
          .catch(() => null)
          .finally(() => void refreshHistory());
        streamRef.current = null;
      },
    });

    return () => {
      streamRef.current?.();
      streamRef.current = null;
    };
  }, [refreshHistory, session?.id, session?.status]);

  const handleNewChat = useCallback(() => {
    streamRef.current?.();
    streamRef.current = null;
    setError(null);
    setAgentActive(false);
    setSession(null);
    setConfirming(false);
    setLoadingSession(false);
    setOptimisticMessages([]);
    onSelectSessionRoute(null);
  }, [onSelectSessionRoute]);

  const handleCharacterChange = useCallback(
    (nextCharacterId: string) => {
      setSelectedCharacterId(nextCharacterId);

      if (!activeSessionId) {
        return;
      }

      if ((session?.characterId ?? "") === nextCharacterId) {
        return;
      }

      streamRef.current?.();
      streamRef.current = null;
      setSession(null);
      setConfirming(false);
      setAgentActive(false);
      setError(null);
      setLoadingSession(false);
      setOptimisticMessages([]);
      onSelectSessionRoute(null);
    },
    [activeSessionId, onSelectSessionRoute, session?.characterId],
  );

  const handleDeleteSession = useCallback(
    async (targetSessionId: string) => {
      try {
        await postCreatorService.deleteSession(targetSessionId);

        if (activeSessionId === targetSessionId) {
          streamRef.current?.();
          streamRef.current = null;
          setSession(null);
          setAgentActive(false);
          setConfirming(false);
          setLoadingSession(false);
          setOptimisticMessages([]);
          onSelectSessionRoute(null);
        }

        await refreshHistory();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause));
      }
    },
    [activeSessionId, onSelectSessionRoute, refreshHistory],
  );

  const runtimeSourceMessages = useMemo(
    () => [...(session?.messages ?? []), ...optimisticMessages],
    [optimisticMessages, session?.messages],
  );

  const convertedMessages = useExternalMessageConverter({
    callback: convertChatMessage,
    messages: runtimeSourceMessages,
    isRunning: session?.status === "running",
    joinStrategy: "none",
  });

  const threadListAdapter = useMemo<ExternalStoreThreadListAdapter>(() => {
    const threads = historySessions.map((item) => ({
      id: item.id,
      remoteId: item.id,
      status: "regular" as const,
      title: item.title || "New chat",
    }));

    if (
      activeSessionId &&
      !threads.some((item) => item.id === activeSessionId)
    ) {
      threads.unshift({
        id: activeSessionId,
        remoteId: activeSessionId,
        status: "regular" as const,
        title: session?.title?.trim() || "New chat",
      });
    }

    return {
      threadId: activeSessionId ?? undefined,
      isLoading: loadingHistory,
      threads,
      archivedThreads: [],
      onSwitchToNewThread: handleNewChat,
      onSwitchToThread: (targetSessionId) => {
        if (targetSessionId === activeSessionId) {
          return;
        }

        setError(null);
        setLoadingSession(true);
        setAgentActive(false);
        onSelectSessionRoute(targetSessionId);
      },
      onDelete: (targetSessionId) => handleDeleteSession(targetSessionId),
    };
  }, [
    activeSessionId,
    handleDeleteSession,
    handleNewChat,
    historySessions,
    loadingHistory,
    onSelectSessionRoute,
    session?.title,
  ]);

  const sendSessionMessage = useCallback(
    async (content: string) => {
      const trimmed = content.trim();
      if (!trimmed) {
        return;
      }

      const optimisticMessage = createOptimisticUserMessage(trimmed);
      setOptimisticMessages([optimisticMessage]);
      setSending(true);
      setError(null);

      try {
        let activeSession = session;

        if (!activeSession) {
          activeSession = await postCreatorService.createSession(
            selectedCharacterId || undefined,
          );
          setSession(activeSession);
          onSelectSessionRoute(activeSession.id);
        }

        const nextSession = await postCreatorService.sendMessage(
          activeSession.id,
          trimmed,
          llmModelId,
        );

        setSession(nextSession);

        if (sessionId !== activeSession.id) {
          onSelectSessionRoute(activeSession.id);
        }

        void refreshHistory();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause));
      } finally {
        setOptimisticMessages([]);
        setSending(false);
      }
    },
    [
      llmModelId,
      onSelectSessionRoute,
      refreshHistory,
      selectedCharacterId,
      session,
      sessionId,
    ],
  );

  const handleSend = useCallback(
    async (message: AppendMessage) => {
      const content = extractTextContent(message);
      if (!content) {
        return;
      }

      await sendSessionMessage(content);
    },
    [sendSessionMessage],
  );

  const handleAskUserChoice = useCallback(
    (choice: string) => {
      if (isFreeformAskUserChoice(choice)) {
        composerRef.current?.focus();
        return;
      }

      void sendSessionMessage(choice);
    },
    [sendSessionMessage],
  );

  const handleConfirm = useCallback(async () => {
    if (!session?.draft) {
      return;
    }

    const lastUserMessage = [...(session.messages ?? [])]
      .reverse()
      .find((message) => message.role === "user");
    const prompt =
      lastUserMessage?.text?.trim() ||
      session.draft.summary ||
      session.draft.task ||
      "Generate the confirmed post.";
    const referenceUrls = [
      ...(session.draft.referenceAssetUrls ?? []),
      ...(session.draft.loraUrls ?? []),
      ...(session.draft.referenceUrls ?? []),
    ];

    setConfirming(true);
    setError(null);

    try {
      await agentPanelRef.current?.start({
        prompt,
        referenceUrls,
        modelId: llmModelId,
      });

      const nextSession = await postCreatorService.getSession(session.id);
      setSession(nextSession);
      setAgentActive(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setConfirming(false);
    }
  }, [llmModelId, session]);

  const handleStop = useCallback(async () => {
    if (!session?.currentRunId) {
      return;
    }

    setStopping(true);
    setError(null);

    try {
      await postCreatorService.cancelAgentRun(session.currentRunId);
      const nextSession = await postCreatorService.getSession(session.id);
      setSession(nextSession);
      setAgentActive(false);
      void refreshHistory();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setStopping(false);
    }
  }, [refreshHistory, session]);

  const handleAgentTerminal = useCallback(() => {
    if (!session?.id) {
      void refreshHistory();
      return;
    }

    void postCreatorService
      .getSession(session.id)
      .then((nextSession) => {
        setSession(nextSession);
        setAgentActive(false);
      })
      .catch((cause) => {
        setError(cause instanceof Error ? cause.message : String(cause));
      })
      .finally(() => {
        void refreshHistory();
      });
  }, [refreshHistory, session?.id]);

  const runtime = useExternalStoreRuntime({
    messages: convertedMessages,
    isRunning: session?.status === "running",
    isDisabled: loadingSession || sending,
    onNew: handleSend,
    onCancel: handleStop,
    adapters: {
      threadList: threadListAdapter,
    },
  });

  const askUserActions = useMemo<AskUserActionContextValue>(
    () => ({
      activeMessageId: activeAskUserMessageId,
      isSubmitting: sending,
      onSelectChoice: handleAskUserChoice,
    }),
    [activeAskUserMessageId, handleAskUserChoice, sending],
  );

  return (
    <AssistantRuntimeProvider
      key={activeSessionId ?? "__new__"}
      runtime={runtime}
    >
      <AskUserActionContext.Provider value={askUserActions}>
        <div className="relative flex h-dvh w-full overflow-hidden bg-[#070a0f] text-neutral-100">
          <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(19,29,43,0.78)_0%,rgba(7,10,15,0.98)_46%,rgba(7,10,15,1)_100%)]" />
          <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.055)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.055)_1px,transparent_1px)] bg-size-[44px_44px] opacity-[0.18]" />

          <aside
            className={cx(
              "absolute inset-y-0 left-0 z-30 flex shrink-0 flex-col border-r border-white/8 bg-[#090d13]/95 shadow-[18px_0_80px_rgba(0,0,0,0.34)] backdrop-blur-xl transition-all duration-200 ease-out lg:relative lg:z-10 lg:bg-[#090d13]/90 lg:shadow-[18px_0_80px_rgba(0,0,0,0.22)]",
              drawerOpen ? "w-80" : "w-0 -translate-x-full lg:translate-x-0",
            )}
          >
            <div
              className={cx(
                "flex h-full min-w-80 flex-col",
                drawerOpen ? "opacity-100" : "pointer-events-none opacity-0",
              )}
            >
              <div className="px-4 pb-4 pt-5">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="inline-flex items-center gap-2 text-[11px] uppercase tracking-[0.24em] text-cyan-100/70">
                      <Sparkles className="h-3.5 w-3.5" />
                      Post Studio
                    </div>
                    <div className="mt-2 truncate text-lg font-medium text-white">
                      Assistant Runs
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDrawerOpen(false)}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-white/5 text-neutral-400 hover:bg-white/10 hover:text-neutral-100"
                    aria-label="Close chat history"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2">
                  <div className="rounded-2xl border border-white/8 bg-white/4 px-3 py-3">
                    <div className="text-[10px] uppercase tracking-[0.18em] text-neutral-500">
                      Chats
                    </div>
                    <div className="mt-1 text-lg text-neutral-100">
                      {historySessions.length}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-white/8 bg-white/4 px-3 py-3">
                    <div className="text-[10px] uppercase tracking-[0.18em] text-neutral-500">
                      Active
                    </div>
                    <div className="mt-1 truncate text-sm leading-7 text-neutral-100">
                      {selectedCharacter?.input.name || "No character"}
                    </div>
                  </div>
                </div>
              </div>

              <div className="px-4 pb-4">
                <ThreadListPrimitive.New className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl border border-cyan-200/20 bg-cyan-200/10 px-3 text-sm font-medium text-cyan-50 shadow-[0_14px_50px_rgba(103,232,249,0.08)] transition hover:bg-cyan-200/14 disabled:cursor-not-allowed disabled:opacity-60">
                  <Plus className="h-4 w-4" />
                  New chat
                </ThreadListPrimitive.New>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
                <div className="mb-2 flex items-center gap-2 px-2 text-[10px] uppercase tracking-[0.2em] text-neutral-600">
                  <History className="h-3.5 w-3.5" />
                  History
                </div>
                {loadingHistory && historySessions.length === 0 ? (
                  <div className="rounded-2xl border border-white/8 bg-white/4 px-3 py-4 text-xs text-neutral-500">
                    Loading...
                  </div>
                ) : historySessions.length === 0 ? (
                  <div className="rounded-2xl border border-white/8 bg-white/4 px-3 py-4 text-xs leading-6 text-neutral-500">
                    No previous chats yet.
                  </div>
                ) : (
                  <ThreadListPrimitive.Root>
                    <div className="space-y-1">
                      <ThreadListPrimitive.Items>
                        {() => (
                          <HistoryThreadItem summariesById={summariesById} />
                        )}
                      </ThreadListPrimitive.Items>
                    </div>
                  </ThreadListPrimitive.Root>
                )}
              </div>
            </div>
          </aside>

          <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
            <header className="sticky top-0 z-10 border-b border-white/8 bg-[#080c12]/75 px-4 py-3 backdrop-blur-xl sm:px-6">
              <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4">
                <div className="flex min-w-0 items-center gap-3">
                  {!drawerOpen ? (
                    <button
                      type="button"
                      onClick={() => setDrawerOpen(true)}
                      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/5 text-neutral-300 hover:bg-white/10"
                      aria-label="Open chat history"
                    >
                      <PanelLeft className="h-4 w-4" />
                    </button>
                  ) : null}
                  <div className="min-w-0">
                    <h1 className="truncate text-sm font-medium text-neutral-100 sm:text-base">
                      {session?.title?.trim() ||
                        (loadingSession && sessionId
                          ? "Loading chat..."
                          : "New chat")}
                    </h1>
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-neutral-500">
                      <CalendarClock className="h-3.5 w-3.5" />
                      <span>
                        {session
                          ? formatRelativeTime(session.updatedAt)
                          : "Ready"}
                      </span>
                      {selectedCharacter?.input.name ? (
                        <span className="truncate">
                          / {selectedCharacter.input.name}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span
                    className={cx(
                      "hidden rounded-full border px-3 py-1.5 text-xs sm:inline-flex",
                      statusTone(session?.status),
                    )}
                  >
                    {session?.status?.replaceAll("_", " ") || "idle"}
                  </span>
                  <span className="hidden rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-neutral-400 md:inline-flex">
                    {llmModelId.split("/").at(-1) || llmModelId}
                  </span>
                </div>
              </div>
            </header>

            <ThreadPrimitive.Root className="relative mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col overflow-hidden">
              <ThreadPrimitive.Viewport
                turnAnchor="top"
                className="min-h-0 flex-1 overflow-y-auto px-4 pt-6 sm:px-6 lg:px-8"
              >
                <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 pb-8">
                  {loadingSession ? (
                    <div className="flex w-full gap-3">
                      <div className="mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl border border-white/10 bg-white/5 text-neutral-300">
                        <Loader2 className="h-4 w-4 animate-spin text-cyan-300" />
                      </div>
                      <div className="min-w-0 flex-1 pt-0.5">
                        <div className="mb-2 flex items-center gap-2 text-[11px] uppercase tracking-[0.28em] text-neutral-500">
                          Workflow
                        </div>
                        <div className="text-[15px] leading-7 text-neutral-400">
                          Starting chat...
                        </div>
                      </div>
                    </div>
                  ) : null}

                  {!loadingSession ? (
                    <AuiIf condition={(state) => state.thread.isEmpty}>
                      <div className="flex min-h-[min(420px,58vh)] items-center py-4">
                        <EmptyState />
                      </div>
                    </AuiIf>
                  ) : null}

                  <ThreadPrimitive.Messages>
                    {({ message }) =>
                      message.role === "user" ? (
                        <UserMessageView />
                      ) : (
                        <AssistantMessageView />
                      )
                    }
                  </ThreadPrimitive.Messages>

                  {session && !agentActive ? (
                    <ConfirmationCard
                      session={session}
                      confirming={confirming}
                      onConfirm={() => void handleConfirm()}
                      onRefine={() => composerRef.current?.focus()}
                    />
                  ) : null}

                  {session?.status !== "completed" ? (
                    <div className="w-full">
                      <AgentRunPanel
                        ref={agentPanelRef}
                        sessionId={session?.id ?? null}
                        currentRunId={session?.currentRunId ?? null}
                        characterId={selectedCharacterId || null}
                        onActiveChange={setAgentActive}
                        onTerminal={handleAgentTerminal}
                      />
                    </div>
                  ) : null}
                </div>
              </ThreadPrimitive.Viewport>

              <ThreadPrimitive.ViewportFooter className="mx-auto w-full max-w-4xl shrink-0 px-4 pb-4 sm:px-6 lg:px-8">
                {error ? (
                  <div className="mb-3 rounded-2xl border border-rose-400/20 bg-rose-500/10 px-4 py-3 text-sm text-rose-100 shadow-[0_18px_70px_rgba(0,0,0,0.25)]">
                    {error}
                  </div>
                ) : null}

                <ComposerShell
                  characters={characters}
                  selectedCharacterId={selectedCharacterId}
                  loadingCharacters={loadingCharacters}
                  loadingSession={loadingSession}
                  llmModelId={llmModelId}
                  models={models}
                  sending={sending}
                  stopping={stopping}
                  isSessionRunning={session?.status === "running"}
                  composerRef={composerRef}
                  onCharacterChange={handleCharacterChange}
                  onModelChange={setLlmModelId}
                />
              </ThreadPrimitive.ViewportFooter>
            </ThreadPrimitive.Root>
          </div>
        </div>
      </AskUserActionContext.Provider>
    </AssistantRuntimeProvider>
  );
}
