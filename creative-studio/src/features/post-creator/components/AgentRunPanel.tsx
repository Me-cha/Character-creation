import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { Bot, Loader2, Square } from "lucide-react";
import {
  type PostAgentEvent,
  type PostAgentRunResponse,
  type PostAgentStepState,
} from "../../../api/postCreator.ts";
import { postCreatorService } from "../services/postCreatorService.ts";
import { AgentEventTimeline, PostPackageCard } from "./AgentEventTimeline.tsx";

export interface AgentRunPanelHandle {
  start: (input: {
    prompt: string;
    referenceUrls?: string[];
    modelId: string;
  }) => Promise<void>;
  isActive: () => boolean;
}

function StatusPill({ status }: { status: string | null | undefined }) {
  const palette: Record<string, string> = {
    planning: "bg-amber-500/15 text-amber-200 border-amber-400/30",
    executing: "bg-cyan-500/15 text-cyan-200 border-cyan-400/30",
    awaiting_user: "bg-violet-500/15 text-violet-200 border-violet-400/30",
    completed: "bg-emerald-500/15 text-emerald-200 border-emerald-400/30",
    failed: "bg-rose-500/15 text-rose-200 border-rose-400/30",
    canceled: "bg-neutral-500/15 text-neutral-300 border-neutral-400/30",
  };
  const tone =
    palette[status ?? ""] ?? "bg-white/5 text-neutral-300 border-white/10";
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] uppercase tracking-[0.18em] ${tone}`}
    >
      {status ?? "idle"}
    </span>
  );
}

function StepRow({ state }: { state: PostAgentStepState }) {
  const statusColor: Record<string, string> = {
    pending: "text-neutral-500",
    running: "text-cyan-300",
    awaiting_user: "text-violet-300",
    succeeded: "text-emerald-300",
    failed: "text-rose-300",
    skipped: "text-neutral-500",
  };
  return (
    <div className="rounded-xl border border-white/10 bg-white/2 p-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-mono text-[13px] text-neutral-100">
          <span className="text-neutral-500">{state.id}</span>
          <span>·</span>
          <span>{state.tool}</span>
        </div>
        <span
          className={`text-[11px] uppercase tracking-wide ${statusColor[state.status] ?? ""}`}
        >
          {state.status}
        </span>
      </div>
      {state.errorMessage ? (
        <div className="mt-2 rounded bg-rose-500/10 px-2 py-1 text-[12px] text-rose-200">
          {state.errorMessage}
        </div>
      ) : null}
      {state.artifacts && state.artifacts.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {state.artifacts.map((artifact, idx) => (
            <a
              key={`${artifact.url}-${idx}`}
              href={artifact.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[12px] text-neutral-200 hover:bg-white/10"
            >
              {artifact.kind}
            </a>
          ))}
        </div>
      ) : null}
      {state.durationMs != null ? (
        <div className="mt-1 text-[11px] text-neutral-500">
          {state.durationMs} ms
          {state.costUsd != null ? ` · $${state.costUsd.toFixed(4)}` : ""}
        </div>
      ) : null}
    </div>
  );
}

function isActiveStatus(status: string | null | undefined): boolean {
  return status === "planning" || status === "executing";
}

export const AgentRunPanel = forwardRef<
  AgentRunPanelHandle,
  {
    sessionId: string | null;
    characterId: string | null;
    onActiveChange?: (active: boolean) => void;
  }
>(function AgentRunPanel({ sessionId, characterId, onActiveChange }, ref) {
  const [run, setRun] = useState<PostAgentRunResponse | null>(null);
  const [events, setEvents] = useState<PostAgentEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const unsubRef = useRef<(() => void) | null>(null);

  useEffect(() => () => unsubRef.current?.(), []);

  useEffect(() => {
    onActiveChange?.(isActiveStatus(run?.status));
  }, [run?.status, onActiveChange]);

  const subscribe = (runId: string) => {
    unsubRef.current?.();
    unsubRef.current = postCreatorService.subscribeToAgentRun(runId, {
      onEvent: (event) => {
        setEvents((prev) => [...prev, event].slice(-80));
        if (
          event.type === "status" ||
          event.type === "final" ||
          event.type === "error" ||
          event.type === "plan" ||
          event.type === "tool_result" ||
          event.type === "ask_user"
        ) {
          void postCreatorService
            .getAgentRun(runId)
            .then(setRun)
            .catch(() => null);
        }
      },
      onError: (message) => setError(message),
    });
  };

  useImperativeHandle(
    ref,
    () => ({
      isActive: () => isActiveStatus(run?.status),
      start: async ({ prompt, referenceUrls, modelId }) => {
        if (!sessionId) {
          setError("Session is still initializing.");
          return;
        }
        setError(null);
        setEvents([]);
        try {
          const response = await postCreatorService.startAgentRun(sessionId, {
            prompt: prompt.trim(),
            characterId: characterId || null,
            llmModelId: modelId,
            referenceUrls: referenceUrls ?? [],
          });
          setRun(response);
          subscribe(response.runId);
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause));
          throw cause;
        }
      },
    }),
    [sessionId, characterId, run?.status],
  );

  const cancel = async () => {
    if (!run) return;
    try {
      const next = await postCreatorService.cancelAgentRun(run.runId);
      setRun(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const stepStates = run?.stepStates ?? [];
  const status = run?.status;

  if (!run && !error) {
    return null;
  }

  return (
    <section className="rounded-[32px] border border-white/10 bg-[#0f141c]/92 p-5 shadow-[0_24px_70px_rgba(0,0,0,0.28)] backdrop-blur-xl sm:p-6">
      <header className="mb-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-cyan-300" />
          <div className="text-sm uppercase tracking-[0.28em] text-cyan-200">
            Agent Run
          </div>
        </div>
        <div className="flex items-center gap-2">
          <StatusPill status={status} />
          {isActiveStatus(status) ? (
            <button
              type="button"
              onClick={() => void cancel()}
              className="inline-flex items-center gap-1 rounded-full border border-rose-400/30 bg-rose-500/10 px-3 py-1 text-xs text-rose-200"
            >
              <Square className="h-3 w-3" /> Cancel
            </button>
          ) : null}
          {run ? (
            <span className="text-xs text-neutral-500">
              run {run.runId.slice(-6)} · ${run.costUsdTotal.toFixed(4)}
            </span>
          ) : null}
        </div>
      </header>

      {error ? (
        <div className="mb-4 rounded-2xl border border-rose-400/30 bg-rose-500/10 p-3 text-sm text-rose-200">
          {error}
        </div>
      ) : null}

      {!events.length && isActiveStatus(status) ? (
        <div className="mb-4 rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-neutral-300">
          <div className="flex items-center gap-2 text-neutral-100">
            <Loader2 className="h-4 w-4 animate-spin text-cyan-300" />
            Listening for agent events…
          </div>
          <div className="mt-1 text-xs text-neutral-500">
            The run is active. Thinking, tool calls, and results will stream
            here.
          </div>
        </div>
      ) : null}

      {events.length > 0 ? <AgentEventTimeline events={events} /> : null}

      {stepStates.length > 0 ? (
        <details className="mt-4 rounded-2xl border border-white/10 bg-black/20 p-4">
          <summary className="cursor-pointer text-[11px] uppercase tracking-[0.28em] text-neutral-500">
            Step States ({stepStates.length})
          </summary>
          <div className="mt-3 grid" style={{ gap: "0.5rem" }}>
            {stepStates.map((state) => (
              <StepRow key={state.id} state={state} />
            ))}
          </div>
        </details>
      ) : null}

      {run?.result ? (
        <div className="mt-4">
          <PostPackageCard postPackage={run.result} />
        </div>
      ) : null}
    </section>
  );
});

export interface AgentModelOption {
  id: string;
  label: string;
  supportsUseCases?: string[];
  supportsTools?: boolean;
  defaultForUseCases?: string[];
}

export function extractAgentModels(llmProviders: {
  providers?: Array<{ id: string; models?: AgentModelOption[] }>;
}): AgentModelOption[] {
  const provider = (llmProviders.providers ?? []).find(
    (p) => p.id === "openrouter",
  );
  const models = provider?.models ?? [];
  return models.filter(
    (m) =>
      m.supportsTools &&
      (m.supportsUseCases ?? []).includes("post-creator-agent"),
  );
}

export function defaultAgentModelId(models: AgentModelOption[]): string {
  const preferred = models.find((m) =>
    (m.defaultForUseCases ?? []).includes("post-creator-agent"),
  );
  return preferred?.id ?? models[0]?.id ?? "deepseek/deepseek-v3.2-exp";
}

export function extractUrls(text: string): string[] {
  return Array.from(text.matchAll(/https?:\/\/\S+/gi)).map((m) =>
    m[0].replace(/[),.;]+$/, ""),
  );
}
}
