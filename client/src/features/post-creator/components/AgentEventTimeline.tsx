import {
  Bot,
  BrainCircuit,
  Check,
  ChevronRight,
  ChevronDown,
  Info,
  Loader2,
  Package,
  Wrench,
  AlertTriangle,
  Play,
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
    <pre className="my-2 max-w-full overflow-x-auto rounded bg-black/20 p-3 font-mono text-[10px] sm:text-[11px] leading-5 text-neutral-400">
      {formatJson(value)}
    </pre>
  );
}

function EventRow({
  event,
  nextEvent,
}: {
  event: PostAgentEvent;
  nextEvent?: PostAgentEvent;
}) {
  let title = "Status update";
  let content = event.text;

  if (event.type === "reasoning") {
    // A subtle text line for reasoning blocks
    title = content ? content.split('\n')[0].slice(0, 60) + (content.length > 60 ? '...' : '') : "Evaluating";
    content = event.text;
  } else if (event.type === "tool_call") {
    title = `Using ${event.tool || "tool"}`;
    content = undefined;
  } else if (event.type === "tool_result") {
    title = `Result from ${event.tool || "tool"}`;
    content = event.error ? event.error : undefined;
  } else if (event.type === "plan") {
    title = "Created execution plan";
    content = event.plan?.goal;
  }

  // Hide noisy top-level events
  if (
    event.type === "status" ||
    event.type === "ask_user" ||
    event.type === "final" ||
    event.type === "error"
  ) {
    return null;
  }

  const isReasoning = event.type === "reasoning";
  const isToolResult = event.type === "tool_result";

  // Create an appropriate dot or icon for the trace logic 
  let icon = <span className="mt-1 flex h-1.5 w-1.5 shrink-0 rounded-full bg-neutral-600" />;
  if (event.type === "tool_call") {
    icon = <span className="mt-1 flex h-2 w-2 shrink-0 rounded border border-neutral-500 bg-transparent" />; // Square-ish indicator 
  } else if (isToolResult) {
    icon = <span className="mt-1 flex h-2 w-2 shrink-0 rounded border border-emerald-500/50 bg-emerald-500/20" />; // Filled indicator
  }

  const hasPayload = !!(event.args || event.result) || (isReasoning && content && content.length > title.length);

  return (
    <div className="relative flex min-w-0 flex-col gap-1 py-1.5">
      {!hasPayload ? (
        <div className="flex items-start gap-2.5 text-[13px] leading-relaxed text-neutral-300">
           {icon}
          <div className="min-w-0 flex-1">{title}</div>
        </div>
      ) : (
        <details className="group [&_summary::-webkit-details-marker]:hidden">
          <summary className="flex cursor-pointer select-none items-start gap-2.5 text-[13px] leading-relaxed text-neutral-300 hover:text-neutral-100">
            {icon}
            <div className="flex flex-1 items-center gap-2">
               <span className={isReasoning ? "font-medium" : ""}>{title}</span>
               <div className="mt-0.5 shrink-0 flex items-center justify-center text-neutral-500 group-open:text-neutral-300">
                 <ChevronRight className="h-3 w-3 transition-transform group-open:rotate-90" />
               </div>
            </div>
          </summary>
          <div className="ml-4 mt-2 border-l-2 border-white/5 pl-3 py-0.5 text-[13px] leading-relaxed text-neutral-400">
            {isReasoning && content && (
               <div className="whitespace-pre-wrap">{content}</div>
            )}
            {!isReasoning && content && (
               <div className="whitespace-pre-wrap">{content}</div>
            )}
            {event.args && (
              <div>
                <div className="text-[10px] uppercase tracking-wider text-neutral-500">
                  Input
                </div>
                <PayloadPreview value={event.args} />
              </div>
            )}
            {event.result && (
              <div className="mt-2">
                <div className="text-[10px] uppercase tracking-wider text-neutral-500">
                  Output
                </div>
                <PayloadPreview value={event.result} />
              </div>
            )}
          </div>
        </details>
      )}
    </div>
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
      className="group mt-3 mb-2 [&_summary::-webkit-details-marker]:hidden"
      open={!isFinished}
    >
      <summary className="flex cursor-pointer select-none items-center gap-1.5 text-[13px] text-neutral-400 hover:text-neutral-200">
        <ChevronRight className="h-3.5 w-3.5 transition-transform group-open:rotate-90" />
        {isFinished ? (
          <span className="flex items-center gap-2">
             Thought process
          </span>
        ) : (
          <span className="flex items-center gap-2 text-neutral-300">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-cyan-400" /> Thinking...
          </span>
        )}
      </summary>
      
      {/* The tree vertical line aligned right under the Chevron */}
      <div className="mt-2.5 ml-[6px] border-l-[1.5px] border-neutral-800 pl-4 space-y-0 pb-1">
        {internalEvents.map((event, i) => (
          <EventRow key={i} event={event} nextEvent={internalEvents[i + 1]} />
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
    <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/5 p-4 mt-2">
      <div className="flex items-center gap-2 mb-3 text-emerald-400 text-sm font-medium">
        <Package className="h-4 w-4" />
        Final Package Ready
      </div>
      {postPackage.caption && (
        <div className="whitespace-pre-wrap text-[14px] text-neutral-200 leading-relaxed">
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
