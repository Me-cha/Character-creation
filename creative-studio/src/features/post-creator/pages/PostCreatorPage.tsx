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
  Bot,
  CheckCheck,
  Loader2,
  MessageSquare,
  PanelLeft,
  Plus,
  SendHorizontal,
  Sparkles,
  Square,
  Trash2,
  User2,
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
  return preferred?.id ?? models[0]?.id ?? "google/gemini-3.1-pro-preview";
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
    <label className="inline-flex min-w-0 items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-neutral-300">
      <span className="whitespace-nowrap text-neutral-500">Model</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        className="min-w-0 bg-transparent pr-5 text-xs text-neutral-100 outline-none"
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
    <label className="inline-flex min-w-0 items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-neutral-300">
      <span className="whitespace-nowrap text-neutral-500">Character</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        className="min-w-0 bg-transparent pr-5 text-xs text-neutral-100 outline-none"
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
    <div className="min-w-0 flex-1 rounded-3xl border border-white/10 bg-white/5 p-4 sm:p-5">
      <div className="mb-3 flex items-center gap-2 text-[11px] uppercase tracking-[0.28em] text-emerald-300">
        Final Output
      </div>
      <div className="space-y-4">
        <div>
          <div className="text-xl text-white">{plan.conceptTitle}</div>
          <div className="mt-1 text-sm text-neutral-400">
            {plan.recommendedFormat} for {plan.audience}
          </div>
        </div>
        <div className="rounded-2xl border border-white/10 bg-black/20 p-4 text-sm leading-7 text-neutral-100">
          <div className="mb-2 text-[11px] uppercase tracking-[0.28em] text-neutral-500">
            Summary
          </div>
          <div>{message.text}</div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-white/10 bg-black/20 p-4">
            <div className="text-[11px] uppercase tracking-[0.28em] text-neutral-500">
              Hook
            </div>
            <div className="mt-2 text-sm leading-7 text-neutral-100">
              {plan.hook}
            </div>
          </div>
          <div className="rounded-2xl border border-white/10 bg-black/20 p-4">
            <div className="text-[11px] uppercase tracking-[0.28em] text-neutral-500">
              Creative Direction
            </div>
            <div className="mt-2 text-sm leading-7 text-neutral-100">
              {plan.creativeDirection}
            </div>
          </div>
        </div>
        <details
          className="rounded-2xl border border-white/10 bg-black/20 p-4"
          open
        >
          <summary className="cursor-pointer text-[11px] uppercase tracking-[0.28em] text-neutral-500">
            Caption
          </summary>
          <div className="mt-3 whitespace-pre-wrap text-sm leading-7 text-neutral-100">
            {plan.caption}
          </div>
          {plan.voiceoverScript ? (
            <div className="mt-4 border-t border-white/10 pt-4">
              <div className="text-[11px] uppercase tracking-[0.28em] text-neutral-500">
                Voiceover
              </div>
              <div className="mt-2 whitespace-pre-wrap text-sm leading-7 text-neutral-100">
                {plan.voiceoverScript}
              </div>
            </div>
          ) : null}
        </details>
        <details className="rounded-2xl border border-white/10 bg-black/20 p-4">
          <summary className="cursor-pointer text-[11px] uppercase tracking-[0.28em] text-neutral-500">
            Storyboard
          </summary>
          <div className="mt-3 space-y-3">
            {plan.storyboard.map((beat) => (
              <div
                key={beat.order}
                className="rounded-2xl border border-white/10 bg-white/5 p-3"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="text-sm text-white">{beat.title}</div>
                  <div className="text-[11px] uppercase tracking-[0.28em] text-neutral-500">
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
        <details className="rounded-2xl border border-white/10 bg-black/20 p-4">
          <summary className="cursor-pointer text-[11px] uppercase tracking-[0.28em] text-neutral-500">
            Prompts and Execution
          </summary>
          <div className="mt-3 space-y-3">
            {plan.assetPrompts.map((asset) => (
              <div
                key={`${asset.label}-${asset.service}`}
                className="rounded-2xl border border-white/10 bg-white/5 p-3"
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
              <div className="rounded-2xl border border-white/10 bg-white/5 p-3">
                <div className="text-[11px] uppercase tracking-[0.28em] text-neutral-500">
                  Checklist
                </div>
                <div className="mt-3 space-y-2 text-sm leading-7 text-neutral-100">
                  {plan.productionChecklist.map((item) => (
                    <div key={item}>{item}</div>
                  ))}
                </div>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/5 p-3">
                <div className="text-[11px] uppercase tracking-[0.28em] text-neutral-500">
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

  return (
    <div className="min-w-0 flex-1 rounded-3xl border border-cyan-400/20 bg-cyan-500/10 p-4 sm:p-5">
      <div className="mb-2 flex items-center gap-2 text-[11px] uppercase tracking-[0.28em] text-cyan-200">
        Clarify Direction
      </div>
      <div className="text-sm leading-7 text-cyan-50">{prompt.question}</div>
      {prompt.context ? (
        <div className="mt-3 rounded-2xl border border-cyan-300/15 bg-black/15 px-3 py-2 text-xs leading-6 text-cyan-100/75">
          {prompt.context}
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
  const source = getExternalStoreMessages<PostCreatorChatMessage>(message)[0];
  const text = source?.text || readThreadText(message);

  return (
    <MessagePrimitive.Root className="flex">
      <div className="ml-auto max-w-2xl rounded-3xl bg-[#171d26] px-4 py-3 text-sm leading-7 text-neutral-100 sm:px-5">
        <div className="mb-2 flex items-center justify-end gap-2 text-[11px] uppercase tracking-[0.28em] text-neutral-500">
          <User2 className="h-3.5 w-3.5" />
          You
        </div>
        <div className="whitespace-pre-wrap">{text}</div>
      </div>
    </MessagePrimitive.Root>
  );
}

function AssistantMessageView() {
  const message = useAuiState((state) => state.message);
  const source = getExternalStoreMessages<PostCreatorChatMessage>(message)[0];
  const text =
    source?.text || readThreadText(message) || "Working on your post...";
  const isRunning = message.status.type === "running";

  if (source?.kind === "plan" && source.plan) {
    return (
      <MessagePrimitive.Root className="flex max-w-3xl gap-3">
        <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-emerald-400/25 bg-emerald-500/10 text-emerald-200">
          <Sparkles className="h-4 w-4" />
        </div>
        <PlanCard message={source} plan={source.plan} />
      </MessagePrimitive.Root>
    );
  }

  if (source?.kind === "package" && source.postPackage) {
    return (
      <MessagePrimitive.Root className="flex max-w-3xl gap-3">
        <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/5 text-neutral-300">
          <Bot className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1 pt-0.5">
          <div className="mb-2 flex items-center gap-2 text-[11px] uppercase tracking-[0.28em] text-neutral-500">
            Agent
          </div>
          <PostPackageCard postPackage={source.postPackage} />
        </div>
      </MessagePrimitive.Root>
    );
  }

  if (source?.kind === "ask_user" && source.askUser) {
    return (
      <MessagePrimitive.Root className="flex max-w-3xl gap-3">
        <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-cyan-400/25 bg-cyan-500/10 text-cyan-200">
          <MessageSquare className="h-4 w-4" />
        </div>
        <AskUserCard message={source} prompt={source.askUser} />
      </MessagePrimitive.Root>
    );
  }

  return (
    <MessagePrimitive.Root className="flex max-w-3xl gap-3">
      <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/5 text-neutral-300">
        {isRunning || source?.kind === "status" ? (
          <Loader2 className="h-4 w-4 animate-spin text-cyan-300" />
        ) : (
          <Bot className="h-4 w-4" />
        )}
      </div>
      <div className="min-w-0 flex-1 pt-0.5">
        <div className="mb-2 flex items-center gap-2 text-[11px] uppercase tracking-[0.28em] text-neutral-500">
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
    <ThreadListItemPrimitive.Root className="group/item relative block rounded-xl text-neutral-300 transition-colors hover:bg-white/5 data-[active=true]:bg-white/10 data-[active=true]:text-neutral-100">
      <ThreadListItemPrimitive.Trigger className="group flex w-full items-start gap-2 rounded-xl px-3 py-2 pr-9 text-left">
        <MessageSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 text-neutral-500 group-hover:text-neutral-300" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm leading-5">
            {summary?.title || threadListItem.title || "New chat"}
          </div>
          <div className="mt-0.5 flex items-center gap-2 text-[10px] uppercase tracking-[0.18em] text-neutral-500">
            {summary?.characterName ? (
              <span className="truncate">{summary.characterName}</span>
            ) : null}
            <span>{summary?.status || threadListItem.status}</span>
          </div>
        </div>
      </ThreadListItemPrimitive.Trigger>
      <ThreadListItemPrimitive.Delete
        className="absolute right-2 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-neutral-500 opacity-0 transition-opacity hover:bg-rose-500/10 hover:text-rose-200 group-hover/item:opacity-100 focus-visible:opacity-100"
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
    <div className="flex max-w-3xl gap-3">
      <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-cyan-400/25 bg-cyan-500/10 text-cyan-200">
        <CheckCheck className="h-4 w-4" />
      </div>
      <div className="min-w-0 flex-1 rounded-3xl border border-cyan-400/20 bg-cyan-500/10 p-4 sm:p-5">
        <div className="mb-2 flex items-center gap-2 text-[11px] uppercase tracking-[0.28em] text-cyan-200">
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
            className="inline-flex items-center gap-2 rounded-full bg-cyan-300 px-4 py-2 text-sm font-medium text-slate-950 disabled:cursor-not-allowed disabled:opacity-60"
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
            className="inline-flex items-center gap-2 rounded-full border border-cyan-300/25 px-4 py-2 text-sm text-cyan-50"
          >
            Keep editing in chat
          </button>
        </div>
      </div>
    </div>
  );
}

function EmptyState() {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 rounded-4xl border border-white/10 bg-white/3 px-6 py-8 text-left shadow-[0_24px_80px_rgba(0,0,0,0.28)] backdrop-blur-xl sm:px-8">
      <div className="inline-flex w-fit items-center gap-2 rounded-full border border-cyan-400/20 bg-cyan-500/10 px-3 py-1 text-[11px] uppercase tracking-[0.28em] text-cyan-200">
        <Sparkles className="h-3.5 w-3.5" />
        Post Agent
      </div>
      <div>
        <h2 className="text-2xl font-medium tracking-tight text-white">
          Start a post thread
        </h2>
        <p className="mt-2 max-w-xl text-sm leading-7 text-neutral-400">
          Give the agent the format, channel, goal, and any hard constraints you
          already know.
        </p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <ThreadPrimitive.Suggestion
          prompt="Create a 3-slide Instagram carousel announcing a new character drop with a warm, premium tone."
          send
          className="rounded-2xl border border-white/10 bg-black/20 px-4 py-3 text-left text-sm leading-6 text-neutral-200 transition hover:border-white/20 hover:bg-white/6"
        >
          Instagram carousel launch
        </ThreadPrimitive.Suggestion>
        <ThreadPrimitive.Suggestion
          prompt="Plan a short cinematic reel teasing a LoRA release, with a hook, caption, and image prompts."
          send
          className="rounded-2xl border border-white/10 bg-black/20 px-4 py-3 text-left text-sm leading-6 text-neutral-200 transition hover:border-white/20 hover:bg-white/6"
        >
          Cinematic reel teaser
        </ThreadPrimitive.Suggestion>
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
    <ComposerPrimitive.Root className="rounded-[30px] border border-white/10 bg-[#10151d]/92 backdrop-blur-xl">
      <div className="px-3 pb-3 pt-3">
        <ComposerPrimitive.Input
          ref={composerRef}
          rows={3}
          submitMode="enter"
          disabled={loadingSession || sending || isSessionRunning}
          placeholder="Send a message..."
          className="min-h-24 w-full resize-none bg-transparent px-2 py-2 text-[15px] leading-7 text-neutral-100 outline-none placeholder:text-neutral-500"
        />

        <div className="mt-3 flex flex-wrap items-end justify-between gap-3 border-t border-white/5 px-2 pt-3">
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
              className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-rose-400/25 bg-rose-500/10 text-rose-200 transition hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-60"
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
              className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-cyan-300 text-slate-950 transition hover:bg-cyan-200 disabled:cursor-not-allowed disabled:opacity-60"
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
  const [drawerOpen, setDrawerOpen] = useState(true);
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
      },
      onDone: (nextSession) => {
        setSession(nextSession);
        setConfirming(false);
        streamRef.current = null;
      },
      onError: (message) => {
        setConfirming(false);
        setError(message);
        streamRef.current = null;
      },
    });

    return () => {
      streamRef.current?.();
      streamRef.current = null;
    };
  }, [session?.id, session?.status]);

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
        <div className="relative flex h-dvh w-full overflow-hidden bg-[#090b10] text-neutral-100">
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-72"
            style={{
              background:
                "radial-gradient(circle at top, rgba(42, 77, 121, 0.22), transparent 60%)",
            }}
          />

          <aside
            className={cx(
              "relative z-10 flex shrink-0 flex-col border-r border-white/5 bg-[#0b0f15]/80 backdrop-blur-xl transition-all duration-200 ease-out",
              drawerOpen ? "w-72" : "w-0",
            )}
          >
            <div
              className={cx(
                "flex h-full min-w-72 flex-col",
                drawerOpen ? "opacity-100" : "pointer-events-none opacity-0",
              )}
            >
              <div className="flex items-center justify-between gap-2 px-4 pb-3 pt-4">
                <div className="text-[11px] uppercase tracking-[0.28em] text-neutral-500">
                  Chats
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-full text-neutral-500 hover:bg-white/5 hover:text-neutral-200"
                  aria-label="Close chat history"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="px-3 pb-3">
                <ThreadListPrimitive.New className="inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-neutral-100 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-60">
                  <Plus className="h-4 w-4" />
                  New chat
                </ThreadListPrimitive.New>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
                {loadingHistory && historySessions.length === 0 ? (
                  <div className="px-3 py-4 text-xs text-neutral-500">
                    Loading...
                  </div>
                ) : historySessions.length === 0 ? (
                  <div className="px-3 py-4 text-xs text-neutral-500">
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
            <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-white/5 bg-[#090b10]/80 px-4 py-3 backdrop-blur-xl sm:px-6">
              {!drawerOpen ? (
                <button
                  type="button"
                  onClick={() => setDrawerOpen(true)}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/5 text-neutral-300 hover:bg-white/10"
                  aria-label="Open chat history"
                >
                  <PanelLeft className="h-4 w-4" />
                </button>
              ) : null}
              <h1 className="truncate text-sm font-medium text-neutral-100">
                {session?.title?.trim() ||
                  (loadingSession && sessionId
                    ? "Loading chat..."
                    : "New chat")}
              </h1>
            </header>

            <ThreadPrimitive.Root className="relative mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col overflow-hidden">
              <ThreadPrimitive.Viewport className="flex-1 overflow-y-auto px-4 pb-4 pt-8 sm:px-6 sm:pt-10">
                <div className="flex w-full flex-col gap-6 pb-8">
                  {loadingSession ? (
                    <div className="flex max-w-3xl gap-3">
                      <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/5 text-neutral-300">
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
                      <EmptyState />
                    </AuiIf>
                  ) : null}

                  <ThreadPrimitive.Messages
                    components={{
                      UserMessage: UserMessageView,
                      AssistantMessage: AssistantMessageView,
                    }}
                  />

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
                      />
                    </div>
                  ) : null}
                </div>

                <ThreadPrimitive.ViewportFooter className="sticky bottom-0 border-t border-white/5 bg-linear-to-t from-[#090b10] via-[#090b10]/96 to-transparent px-0 pb-4 pt-4">
                  {error ? (
                    <div className="mb-3 rounded-2xl border border-rose-400/20 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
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
              </ThreadPrimitive.Viewport>
            </ThreadPrimitive.Root>
          </div>
        </div>
      </AskUserActionContext.Provider>
    </AssistantRuntimeProvider>
  );
}
