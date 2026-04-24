import { useEffect, useMemo, useRef, useState } from "react";
import { Play, Square, Loader2, Bot } from "lucide-react";
import {
  type PostAgentEvent,
  type PostAgentRunResponse,
  type PostAgentStepState,
} from "../../../api/postCreator.ts";
import { postCreatorService } from "../services/postCreatorService.ts";
import llmProviders from "../../../config/providers/llmProviders.json";

type LlmModel = {
  id: string;
  label: string;
  supportsUseCases?: string[];
  supportsTools?: boolean;
  defaultForUseCases?: string[];
};

function agentModels(): LlmModel[] {
  const provider = (llmProviders.providers ?? []).find(
    (p: { id: string }) => p.id === "openrouter",
  );
  const models = (provider?.models ?? []) as LlmModel[];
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
    <div className="rounded-xl border border-white/10 bg-black/20 p-3 text-sm">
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

export function AgentRunPanel({
  sessionId,
  characterId,
}: {
  sessionId: string | null;
  characterId: string | null;
}) {
  const models = useMemo(() => agentModels(), []);
  const [modelId, setModelId] = useState<string>(() => defaultAgentModel());
  const [prompt, setPrompt] = useState("");
  const [referenceUrls, setReferenceUrls] = useState("");
  const [run, setRun] = useState<PostAgentRunResponse | null>(null);
  const [events, setEvents] = useState<PostAgentEvent[]>([]);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const unsubRef = useRef<(() => void) | null>(null);

  useEffect(() => () => unsubRef.current?.(), []);

  const stepStates = run?.stepStates ?? [];
  const status = run?.status;

  const canStart =
    !!sessionId && !starting && prompt.trim().length > 0 && !isActive(status);

  const start = async () => {
    if (!sessionId || starting) return;
    setStarting(true);
    setError(null);
    setEvents([]);
    try {
      const urls = referenceUrls
        .split(/[\s,]+/)
        .map((u) => u.trim())
        .filter((u) => u.length > 0);
      const response = await postCreatorService.startAgentRun(sessionId, {
        prompt: prompt.trim(),
        characterId: characterId || null,
        llmModelId: modelId,
        referenceUrls: urls,
      });
      setRun(response);
      subscribe(response.runId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setStarting(false);
    }
  };

  const subscribe = (runId: string) => {
    unsubRef.current?.();
    unsubRef.current = postCreatorService.subscribeToAgentRun(runId, {
      onEvent: (event) => {
        setEvents((prev) => [...prev, event].slice(-60));
        if (
          event.type === "status" ||
          event.type === "final" ||
          event.type === "error" ||
          event.type === "plan"
        ) {
          // Refresh full run state for authoritative data.
          void postCreatorService
            .getAgentRun(runId)
            .then(setRun)
            .catch(() => null);
        }
      },
      onError: (message) => setError(message),
    });
  };

  const cancel = async () => {
    if (!run) return;
    try {
      const next = await postCreatorService.cancelAgentRun(run.runId);
      setRun(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  return (
    <section className="rounded-3xl border border-cyan-400/15 bg-gradient-to-br from-cyan-500/5 to-white/5 p-5">
      <header className="mb-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-cyan-300" />
          <div className="text-sm uppercase tracking-[0.28em] text-cyan-200">
            Agent Run (beta)
          </div>
        </div>
        <div className="flex items-center gap-2">
          <StatusPill status={status} />
          <select
            value={modelId}
            onChange={(e) => setModelId(e.target.value)}
            disabled={isActive(status)}
            className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-neutral-200 outline-none"
          >
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
      </header>

      <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="e.g. Create a reel for Myra like https://www.instagram.com/p/DV_Ed-rDHhe/ using Seedance 2.0 Fast"
          className="min-h-[96px] rounded-2xl border border-white/10 bg-black/20 p-3 text-sm text-neutral-100 outline-none"
          disabled={isActive(status)}
        />
        <textarea
          value={referenceUrls}
          onChange={(e) => setReferenceUrls(e.target.value)}
          placeholder="Reference URLs (one per line)"
          className="min-h-[96px] rounded-2xl border border-white/10 bg-black/20 p-3 text-xs text-neutral-200 outline-none"
          disabled={isActive(status)}
        />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={start}
          disabled={!canStart}
          className="inline-flex items-center gap-2 rounded-full bg-cyan-400 px-4 py-2 text-sm font-medium text-cyan-950 disabled:opacity-40"
        >
          {starting ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Play className="h-4 w-4" />
          )}
          Start Agent Run
        </button>
        {isActive(status) ? (
          <button
            type="button"
            onClick={cancel}
            className="inline-flex items-center gap-2 rounded-full border border-rose-400/30 bg-rose-500/10 px-4 py-2 text-sm text-rose-200"
          >
            <Square className="h-4 w-4" /> Cancel
          </button>
        ) : null}
        {run ? (
          <span className="text-xs text-neutral-500">
            run {run.runId.slice(-6)} · ${run.costUsdTotal.toFixed(4)}
          </span>
        ) : null}
      </div>

      {error ? (
        <div className="mt-3 rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-sm text-rose-200">
          {error}
        </div>
      ) : null}

      {stepStates.length > 0 ? (
        <div className="mt-4">
          <div className="mb-2 text-[11px] uppercase tracking-[0.28em] text-neutral-500">
            Steps
          </div>
          <div className="grid gap-2">
            {stepStates.map((state) => (
              <StepRow key={state.id} state={state} />
            ))}
          </div>
        </div>
      ) : null}

      {run?.result ? (
        <div className="mt-4 rounded-2xl border border-emerald-400/25 bg-emerald-500/5 p-4">
          <div className="mb-2 text-[11px] uppercase tracking-[0.28em] text-emerald-200">
            Final Post
          </div>
          {run.result.media.length > 0 ? (
            <div className="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {run.result.media.map((m, idx) => {
                const isVideo = m.url.match(/\.(mp4|webm|mov)$/i) || m.kind === "video";
                return (
                  <a
                    key={`${m.url}-${idx}`}
                    href={m.url}
                    target="_blank"
                    rel="noreferrer"
                    className="group relative aspect-square overflow-hidden rounded-xl bg-black/40 border border-white/10"
                  >
                    {isVideo ? (
                      <video
                        src={m.url}
                        autoPlay
                        loop
                        muted
                        playsInline
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <img
                        src={m.url}
                        alt="Media"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    )}
                  </a>
                );
              })}
            </div>
          ) : null}
          {run.result.caption ? (
            <div className="whitespace-pre-wrap text-sm leading-7 text-neutral-100">
              {run.result.caption}
            </div>
          ) : null}
          {run.result.hashtags && run.result.hashtags.length > 0 ? (
            <div className="mt-2 text-xs text-neutral-400">
              {run.result.hashtags.join(" ")}
            </div>
          ) : null}
        </div>
      ) : null}

      {events.length > 0 ? (
        <details className="mt-3">
          <summary className="cursor-pointer text-[11px] uppercase tracking-[0.28em] text-neutral-500">
            Event log ({events.length})
          </summary>
          <div className="mt-2 max-h-48 overflow-auto rounded-xl border border-white/10 bg-black/30 p-2 font-mono text-[11px] text-neutral-400">
            {events.map((event, idx) => (
              <div key={idx}>
                <span className="text-cyan-300">{event.type}</span>
                {event.tool ? <> · {event.tool}</> : null}
                {event.status ? <> · {event.status}</> : null}
                {event.error ? (
                  <>
                    {" "}
                    · <span className="text-rose-300">{event.error}</span>
                  </>
                ) : null}
              </div>
            ))}
          </div>
        </details>
      ) : null}
    </section>
  );
}

function isActive(status: string | null | undefined): boolean {
  return status === "planning" || status === "executing";
}
