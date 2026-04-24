import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import {
  Bot,
  CheckCheck,
  Loader2,
  SendHorizontal,
  Sparkles,
  User2,
} from "lucide-react";
import {
  charactersApi,
  type CharacterRecord,
} from "../../../api/characters.ts";
import type {
  PostCreationPlan,
  PostCreatorChatMessage,
  PostCreatorChatSessionResponse,
} from "../../../api/postCreator.ts";
import { postCreatorService } from "../services/postCreatorService.ts";
import { AgentRunPanel } from "../components/AgentRunPanel.tsx";
import llmProviders from "../../../config/providers/llmProviders.json";

function formatDeliverable(value: string): string {
  return value
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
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
        {models.map((m) => (
          <option key={m.id} value={m.id}>
            {m.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function agentModels(): { id: string; label: string; defaultForUseCases?: string[]; supportsTools?: boolean; supportsUseCases?: string[] }[] {
  const provider = (llmProviders.providers ?? []).find(
    (p) => p.id === "openrouter",
  );
  const models = (provider?.models ?? []) as any[];
  return models.filter(
    (m) =>
      m.supportsTools &&
      (m.supportsUseCases ?? []).includes("post-creator-agent"),
  );
}

function defaultAgentModel(): string {
  const models = agentModels();
  const preferred = models.find((m) =>
    (m.defaultForUseCases ?? []).includes("post-creator-agent"),
  );
  return preferred?.id ?? models[0]?.id ?? "google/gemini-2.5-pro";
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

function AssistantMessage({
  label,
  text,
  status = false,
}: {
  label: string;
  text: string;
  status?: boolean;
}) {
  return (
    <div className="flex max-w-3xl gap-3">
      <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/5 text-neutral-300">
        {status ? (
          <Loader2 className="h-4 w-4 animate-spin text-cyan-300" />
        ) : (
          <Bot className="h-4 w-4" />
        )}
      </div>
      <div className="min-w-0 flex-1 pt-0.5">
        <div className="mb-2 flex items-center gap-2 text-[11px] uppercase tracking-[0.28em] text-neutral-500">
          {label}
        </div>
        <div
          className={[
            "whitespace-pre-wrap text-[15px] leading-7",
            status ? "text-neutral-400" : "text-neutral-100",
          ].join(" ")}
        >
          {text}
        </div>
      </div>
    </div>
  );
}

function UserMessage({ text }: { text: string }) {
  return (
    <div className="ml-auto max-w-2xl rounded-3xl bg-[#171d26] px-4 py-3 text-sm leading-7 text-neutral-100 sm:px-5">
      <div className="mb-2 flex items-center justify-end gap-2 text-[11px] uppercase tracking-[0.28em] text-neutral-500">
        <User2 className="h-3.5 w-3.5" />
        You
      </div>
      <div className="whitespace-pre-wrap">{text}</div>
    </div>
  );
}

function PlanBubble({
  message,
  plan,
}: {
  message: PostCreatorChatMessage;
  plan: PostCreationPlan;
}) {
  return (
    <div className="flex max-w-3xl gap-3">
      <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-emerald-400/25 bg-emerald-500/10 text-emerald-200">
        <Sparkles className="h-4 w-4" />
      </div>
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
    </div>
  );
}

function MessageBubble({ message }: { message: PostCreatorChatMessage }) {
  if (message.kind === "plan" && message.plan) {
    return <PlanBubble message={message} plan={message.plan} />;
  }

  if (message.role === "user") {
    return <UserMessage text={message.text} />;
  }

  return (
    <AssistantMessage
      label={message.kind === "status" ? "Workflow" : "Agent"}
      text={message.text}
      status={message.kind === "status"}
    />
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
  if (!session.draft || session.status === "running") {
    return null;
  }

  return (
    <div className="ml-11 max-w-3xl rounded-3xl border border-cyan-400/20 bg-cyan-500/10 p-4 sm:p-5">
      <div className="mb-2 flex items-center gap-2 text-[11px] uppercase tracking-[0.28em] text-cyan-200">
        <CheckCheck className="h-3.5 w-3.5" />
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
  );
}

export function PostCreatorPage() {
  const [characters, setCharacters] = useState<CharacterRecord[]>([]);
  const [selectedCharacterId, setSelectedCharacterId] = useState("");
  const [llmModelId, setLlmModelId] = useState<string>(() => defaultAgentModel());
  const models = useMemo(() => agentModels(), []);
  const [session, setSession] = useState<PostCreatorChatSessionResponse | null>(
    null,
  );
  const [composer, setComposer] = useState("");
  const [loadingCharacters, setLoadingCharacters] = useState(false);
  const [loadingSession, setLoadingSession] = useState(false);
  const [sending, setSending] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const streamRef = useRef<(() => void) | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  const selectedCharacter = useMemo(
    () =>
      characters.find((character) => character.id === selectedCharacterId) ??
      null,
    [characters, selectedCharacterId],
  );

  useEffect(() => {
    const loadCharacters = async () => {
      setLoadingCharacters(true);
      setError(null);
      try {
        const data = await charactersApi.list();
        setCharacters(data);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause));
      } finally {
        setLoadingCharacters(false);
      }
    };

    void loadCharacters();
  }, []);

  useEffect(() => {
    streamRef.current?.();
    streamRef.current = null;
    setSession(null);
    setConfirming(false);

    const createSession = async () => {
      setLoadingSession(true);
      setError(null);
      try {
        const nextSession = await postCreatorService.createSession(
          selectedCharacterId || undefined,
        );
        setSession(nextSession);
      } catch (cause) {
        setSession(null);
        setError(cause instanceof Error ? cause.message : String(cause));
      } finally {
        setLoadingSession(false);
      }
    };

    void createSession();

    return () => {
      streamRef.current?.();
      streamRef.current = null;
    };
  }, [selectedCharacterId]);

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

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [session?.messages.length, session?.status]);

  const handleSend = async () => {
    const content = composer.trim();
    if (!content || !session) {
      return;
    }
    setSending(true);
    setError(null);
    try {
      const nextSession = await postCreatorService.sendMessage(
        session.id,
        content,
      );
      setSession(nextSession);
      setComposer("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSending(false);
    }
  };

  const handleConfirm = async () => {
    if (!session?.draft) {
      return;
    }
    setConfirming(true);
    setError(null);
    try {
      const nextSession = await postCreatorService.confirmSession(session.id, {
        llmModelId,
      });
      setSession(nextSession);
    } catch (cause) {
      setConfirming(false);
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const handleComposerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey) {
      return;
    }
    event.preventDefault();
    if (!sending && !confirming && session?.status !== "running") {
      void handleSend();
    }
  };

  return (
    <div className="flex h-[100dvh] w-screen flex-col bg-[#090b10] text-neutral-100 overflow-hidden">
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-72"
        style={{
          background:
            "radial-gradient(circle at top, rgba(42, 77, 121, 0.22), transparent 60%)",
        }}
      />
      <div className="relative mx-auto flex w-full max-w-4xl flex-1 flex-col overflow-hidden">
        
        <div className="flex-1 overflow-y-auto px-4 pt-8 pb-4 sm:px-6 sm:pt-10 scroll-smooth">
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 pb-8">
            {loadingSession ? (
              <AssistantMessage label="Workflow" text="Starting chat…" status />
            ) : null}

            {[...(session?.messages || [])].reverse().map((message) => (
              <MessageBubble key={message.id} message={message} />
            ))}

            {session ? (
              <ConfirmationCard
                session={session}
                confirming={confirming}
                onConfirm={() => void handleConfirm()}
                onRefine={() => composerRef.current?.focus()}
              />
            ) : null}

            <div ref={endRef} />
            <div className="w-full">
              <AgentRunPanel
                sessionId={session?.id ?? null}
                characterId={selectedCharacterId || null}
              />
            </div>
          </div>
        </div>

        <div className="shrink-0 px-4 pb-4 pt-2 sm:px-6 border-t border-white/5">
          <div className="mx-auto w-full max-w-3xl">
            {error ? (
              <div className="mb-3 rounded-2xl border border-rose-400/20 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
                {error}
              </div>
            ) : null}

            <div className="rounded-[30px] border border-white/10 bg-[#10151d]/92 backdrop-blur-xl">
              <div className="flex flex-wrap items-center gap-2 px-3 pt-3">
                <CharacterComposerSelect
                  value={selectedCharacterId}
                  characters={characters}
                  disabled={
                    loadingCharacters ||
                    loadingSession ||
                    session?.status === "running"
                  }
                  onChange={setSelectedCharacterId}
                />
                <LlmModelSelect
                  value={llmModelId}
                  models={models}
                  disabled={
                    loadingSession ||
                    session?.status === "running"
                  }
                  onChange={setLlmModelId}
                />
                <div className="text-xs text-neutral-500">
                  {selectedCharacter
                    ? `${selectedCharacter.input.name} context will be applied.`
                    : "No character selected. Prompt-only mode."}
                </div>
              </div>

              <div className="px-3 pb-3 pt-2">
                <textarea
                  ref={composerRef}
                  value={composer}
                  onChange={(event) => setComposer(event.target.value)}
                  onKeyDown={handleComposerKeyDown}
                  rows={3}
                  disabled={
                    !session || loadingSession || session.status === "running"
                  }
                  placeholder="Send a message..."
                  className="w-full resize-none bg-transparent px-2 py-2 text-[15px] leading-7 text-neutral-100 outline-none placeholder:text-neutral-500"
                />

                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-white/5 px-2 pt-3">
                  <div className="text-xs text-neutral-500">
                    {session?.status === "running"
                      ? "Agent is working through the current workflow."
                      : "Describe the post naturally. The agent will infer the workflow in chat."}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleSend()}
                    disabled={
                      !session ||
                      !composer.trim() ||
                      sending ||
                      confirming ||
                      session.status === "running"
                    }
                    className="inline-flex items-center gap-2 rounded-full bg-cyan-300 px-4 py-2 text-sm font-medium text-slate-950 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {sending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <SendHorizontal className="h-4 w-4" />
                    )}
                    Send
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
