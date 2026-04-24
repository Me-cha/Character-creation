import { sanitizeForLog } from "./sanitizeForLog.ts";

export type ClientLogChannel = "debug" | "ui-runtime";
export type ClientLogLevel = "debug" | "info" | "warn" | "error";

interface ClientLogEnvelope {
  channel: ClientLogChannel;
  level: ClientLogLevel;
  event: string;
  details?: unknown;
  clientTimestamp: string;
  sessionId: string;
  location?: {
    href: string;
    pathname: string;
  };
  userAgent?: string;
}

interface RequestLoggerContext {
  event: string;
  endpoint?: string;
  generationType?: string;
  method?: string;
  modelId?: string;
  providerId?: string;
  request?: unknown;
}

function createSessionId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }

  return `session-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function createRequestId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }

  return `request-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

const sessionId = createSessionId();
const LOG_SINKS = ["/api/logs/write", "/__local/logs/write"] as const;

function getClientContext() {
  if (typeof window === "undefined") {
    return undefined;
  }

  return {
    href: window.location.href,
    pathname: window.location.pathname,
  };
}

async function postClientLog(envelope: ClientLogEnvelope): Promise<void> {
  if (typeof window === "undefined") {
    return;
  }

  const body = JSON.stringify(envelope);

  for (const target of LOG_SINKS) {
    try {
      const response = await fetch(target, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        keepalive: true,
        body,
      });
      if (response.ok) {
        return;
      }
    } catch {
      // Logging is best-effort and must never break the user flow.
    }
  }

  if (import.meta.env.DEV) {
    console.warn("Client log sink unavailable", envelope.event);
  }
}

export function logClientEvent(
  channel: ClientLogChannel,
  event: string,
  details?: unknown,
  level: ClientLogLevel = "info",
): void {
  const envelope: ClientLogEnvelope = {
    channel,
    level,
    event,
    details: sanitizeForLog(details),
    clientTimestamp: new Date().toISOString(),
    sessionId,
    location: getClientContext(),
    userAgent:
      typeof navigator !== "undefined" ? navigator.userAgent : undefined,
  };

  void postClientLog(envelope);
}

export function logDebug(
  event: string,
  details?: unknown,
  level: ClientLogLevel = "info",
): void {
  logClientEvent("debug", event, details, level);
}

export function logUiRuntime(
  event: string,
  details?: unknown,
  level: ClientLogLevel = "error",
): void {
  logClientEvent("ui-runtime", event, details, level);
}

function normalizeLogDetails(details?: unknown): Record<string, unknown> {
  if (!details || typeof details !== "object" || Array.isArray(details)) {
    return details === undefined ? {} : { details };
  }

  return details as Record<string, unknown>;
}

export function createRequestLogger(context: RequestLoggerContext) {
  const requestId = createRequestId();
  const startedAt = Date.now();
  const baseDetails = {
    requestId,
    event: context.event,
    providerId: context.providerId,
    modelId: context.modelId,
    generationType: context.generationType,
    endpoint: context.endpoint,
    method: context.method,
    request: context.request,
  };

  logDebug(`${context.event}.start`, baseDetails, "info");

  return {
    requestId,
    success(details?: unknown) {
      logDebug(
        `${context.event}.success`,
        {
          ...baseDetails,
          durationMs: Date.now() - startedAt,
          ...normalizeLogDetails(details),
        },
        "info",
      );
    },
    error(error: unknown, details?: unknown) {
      logDebug(
        `${context.event}.error`,
        {
          ...baseDetails,
          durationMs: Date.now() - startedAt,
          error,
          ...normalizeLogDetails(details),
        },
        "error",
      );
    },
  };
}
