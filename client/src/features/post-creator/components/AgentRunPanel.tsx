import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { Bot, Loader2, AlertTriangle } from "lucide-react";
import {
  type PostAgentEvent,
  type PostAgentRunResponse,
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
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] uppercase tracking-[0.18em] ${tone}`}
    >
      {status ?? "idle"}
    </span>
  );
}

function isActiveStatus(status: string | null | undefined): boolean {
  return status === "planning" || status === "executing";
}

function isTerminalStatus(status: string | null | undefined): boolean {
  return (
    status === "completed" ||
    status === "failed" ||
    status === "canceled" ||
    status === "awaiting_user"
  );
}

export const AgentRunPanel = forwardRef<
  AgentRunPanelHandle,
  {
    sessionId: string | null;
    currentRunId?: string | null;
    characterId: string | null;
    onActiveChange?: (active: boolean) => void;
    onTerminal?: () => void;
  }
>(function AgentRunPanel(
  { sessionId, currentRunId, characterId, onActiveChange, onTerminal },
  ref,
) {
  const [run, setRun] = useState<PostAgentRunResponse | null>(null);
  const [events, setEvents] = useState<PostAgentEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const unsubRef = useRef<(() => void) | null>(null);
  const notifiedTerminalRunRef = useRef<string | null>(null);

  useEffect(() => () => unsubRef.current?.(), []);

  useEffect(() => {
    unsubRef.current?.();
    unsubRef.current = null;
    setEvents([]);
    setError(null);
    notifiedTerminalRunRef.current = null;

    if (!currentRunId) {
      setRun(null);
      return;
    }

    let cancelled = false;

    void postCreatorService
      .getAgentRun(currentRunId)
      .then((response) => {
        if (cancelled) {
          return;
        }
        setRun(response);
        if (isActiveStatus(response.status)) {
          subscribe(response.runId);
        }
      })
      .catch((cause) => {
        if (cancelled) {
          return;
        }
        setRun(null);
        setError(cause instanceof Error ? cause.message : String(cause));
      });

    return () => {
      cancelled = true;
      unsubRef.current?.();
      unsubRef.current = null;
    };
  }, [currentRunId]);

  useEffect(() => {
    onActiveChange?.(isActiveStatus(run?.status));
  }, [run?.status, onActiveChange]);

  useEffect(() => {
    if (!run?.runId || !isTerminalStatus(run.status)) {
      return;
    }
    if (notifiedTerminalRunRef.current === run.runId) {
      return;
    }
    notifiedTerminalRunRef.current = run.runId;
    onTerminal?.();
  }, [onTerminal, run?.runId, run?.status]);

  const refreshRun = useCallback((runId: string) => {
    void postCreatorService
      .getAgentRun(runId)
      .then((response) => setRun(response))
      .catch(() => null);
  }, []);

  const subscribe = (runId: string) => {
    unsubRef.current?.();
    unsubRef.current = postCreatorService.subscribeToAgentRun(runId, {
      onEvent: (event) => {
        setEvents((prev) => [...prev, event]);
        if (event.type === "error") {
          setRun((prev) =>
            prev
              ? {
                  ...prev,
                  status: event.status ?? "failed",
                  errorMessage: event.error ?? prev.errorMessage,
                }
              : prev,
          );
        } else if (event.type === "status" && event.status) {
          setRun((prev) => (prev ? { ...prev, status: event.status } : prev));
        } else if (event.type === "final") {
          setRun((prev) => (prev ? { ...prev, status: "completed" } : prev));
        } else if (event.type === "ask_user") {
          setRun((prev) => (prev ? { ...prev, status: "awaiting_user" } : prev));
        }
        if (
          event.type === "status" ||
          event.type === "final" ||
          event.type === "error" ||
          event.type === "plan" ||
          event.type === "tool_result" ||
          event.type === "ask_user"
        ) {
          refreshRun(runId);
        }
      },
      onError: (message) => {
        refreshRun(runId);
        setError(message);
      },
      onClose: () => refreshRun(runId),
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

  const status = run?.status;
  const isRunning = isActiveStatus(status);
  const isFinished = isTerminalStatus(status);

  if (!run && !error && !events.length) {
    return null;
  }

  return (
    <div className="flex max-w-3xl gap-3">
      <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/5 text-neutral-300 shadow-sm">
        {isRunning ? (
          <Loader2 className="h-4 w-4 animate-spin text-cyan-300" />
        ) : (
          <Bot className="h-4 w-4" />
        )}
      </div>
      <div className="min-w-0 flex-1 pt-0.5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-3 text-[11px] uppercase tracking-[0.28em] text-neutral-500">
          <div>Agent Run</div>
          <StatusPill status={status} />
        </div>

        {error ? (
          <div className="mb-3 rounded-2xl border border-rose-400/20 bg-rose-500/10 p-3 text-sm text-rose-200">
            {error}
          </div>
        ) : null}

        <AgentEventTimeline events={events} isFinished={isFinished} />

        {!run?.result && isRunning && (
          <div className="mt-2 text-sm text-cyan-100/70 animate-pulse">
            Working on generation package...
          </div>
        )}

        {run?.result ? (
          <div className="mt-4">
            <PostPackageCard postPackage={run.result} />
          </div>
        ) : null}
      </div>
    </div>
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
  return preferred?.id ?? models[0]?.id ?? "xiaomi/mimo-v2-omni";
}

export function extractUrls(text: string): string[] {
  return Array.from(text.matchAll(/https?:\/\/\S+/gi)).map((m) =>
    m[0].replace(/[),.;]+$/, ""),
  );
}
