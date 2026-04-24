import {
  Bot,
  BrainCircuit,
  Check,
  ChevronRight,
  Info,
  Loader2,
  Package,
  Wrench,
  AlertTriangle,
} from "lucide-react";
import type {
  PostAgentEvent,
  PostAgentPackage,
  PostAgentPlan,
} from "../../../api/postCreator.ts";

function formatJson(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function PayloadPreview({ value }: { value: unknown }) {
  return (
    <pre className="mt-2 max-h-32 overflow-auto rounded bg-black/20 p-2 font-mono text-[10px] text-neutral-400">
      {formatJson(value)}
    </pre>
  );
}

function EventRow({ event }: { event: PostAgentEvent }) {
  let icon = <Info className="h-3.5 w-3.5" />;
  let title = "Status update";
  let content = event.text;

  if (event.type === "reasoning") {
    icon = <BrainCircuit className="h-3.5 w-3.5 text-cyan-400" />;
    title = "Thinking";
    content = event.text;
  } else if (event.type === "tool_call") {
    icon = <Wrench className="h-3.5 w-3.5 text-amber-400" />;
    title = `Using tool: ${event.tool || "unknown"}`;
    content = undefined;
  } else if (event.type === "tool_result") {
    icon = <Check className="h-3.5 w-3.5 text-emerald-400" />;
    title = `Tool result: ${event.tool || "unknown"}`;
    content = event.error ? event.error : undefined;
  } else if (event.type === "plan") {
    icon = <Check className="h-3.5 w-3.5 text-blue-400" />;
    title = "Created execution plan";
    content = event.plan?.goal;
  }

  // Hide noisy things like pure status updates if desired, but let's keep them clean
  if (
    event.type === "status" ||
    event.type === "ask_user" ||
    event.type === "final" ||
    event.type === "error"
  ) {
    return null; // Handled at the top level or ignored in the internal thought process
  }

  const hasPayload = event.args || event.result;

  return (
    <details className="group [&_summary::-webkit-details-marker]:hidden">
      <summary className="flex cursor-pointer items-center gap-2 py-1 text-[13px] text-neutral-300 hover:text-neutral-100">
        <ChevronRight className="h-3.5 w-3.5 text-neutral-500 transition-transform group-open:rotate-90" />
        <div className="flex items-center gap-2">
          {icon}
          <span>{title}</span>
        </div>
      </summary>
      <div className="ml-6 border-l-2 border-white/5 pb-2 pl-3 pt-1 text-[13px] leading-relaxed text-neutral-400">
        {content && <div className="whitespace-pre-wrap">{content}</div>}
        {event.args && (
          <div className="mt-1">
            <div className="text-[10px] uppercase tracking-wider text-neutral-500">
              Args
            </div>
            <PayloadPreview value={event.args} />
          </div>
        )}
        {event.result && (
          <div className="mt-1">
            <div className="text-[10px] uppercase tracking-wider text-neutral-500">
              Result
            </div>
            <PayloadPreview value={event.result} />
          </div>
        )}
      </div>
    </details>
  );
}

export function AgentEventTimeline({
  events,
  isFinished,
}: {
  events: PostAgentEvent[];
  isFinished?: boolean;
}) {
  const internalEvents = events.filter(
    (e) => !["status", "final", "error", "ask_user"].includes(e.type),
  );

  if (internalEvents.length === 0) return null;

  return (
    <details
      className="group mt-2 mb-4 [&_summary::-webkit-details-marker]:hidden"
      open={!isFinished}
    >
      <summary className="flex cursor-pointer items-center gap-2 text-[13px] font-medium text-neutral-400 hover:text-neutral-200">
        <ChevronRight className="h-4 w-4 transition-transform group-open:rotate-90" />
        {isFinished ? (
          <span className="flex items-center gap-2">
            <BrainCircuit className="h-4 w-4" /> Thought process
          </span>
        ) : (
          <span className="flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin" /> Thinking...
          </span>
        )}
      </summary>
      <div className="mt-3 space-y-0.5 border-l-2 border-white/5 ml-2 pl-4">
        {internalEvents.map((event, i) => (
          <EventRow key={i} event={event} />
        ))}
      </div>
    </details>
  );
}

export function PostPackageCard({
  postPackage,
}: {
  postPackage: PostAgentPackage;
}) {
  return (
    <div className="rounded-2xl border border-white/10 bg-black/20 p-4">
      <div className="flex items-center gap-2 mb-3 text-emerald-400 text-sm font-medium">
        <Package className="h-4 w-4" />
        Package generated
      </div>
      {postPackage.caption && (
        <div className="whitespace-pre-wrap text-sm text-neutral-200 leading-relaxed">
          {postPackage.caption}
        </div>
      )}
      {postPackage.media && postPackage.media.length > 0 && (
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {postPackage.media.map((m, i) => {
            const isVideo = m.url.match(/\.(mp4|webm|mov)$/i) || m.kind === "video";
            return (
              <a
                key={i}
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
      )}
    </div>
  );
}
