/**
 * Dev-only Vite middleware that intercepts `/__local/logs/write` and appends
 * structured log entries to ./logs/. The backend `/api/logs/write` endpoint is
 * the primary sink; this plugin exists as a local fallback when the backend is
 * unavailable during `vite dev` / `vite preview`.
 */
import fs from "fs";
import path from "path";
import type { Plugin } from "vite";
import { sanitizeForLog } from "../shared/logging/sanitizeForLog.ts";

type LogChannel = "debug" | "ui-runtime";
type LogLevel = "debug" | "info" | "warn" | "error";

interface LogPayload {
  clientTimestamp?: string;
  details?: unknown;
  event: string;
  level?: LogLevel;
  location?: unknown;
  sessionId?: string;
  source: "client" | "server";
  userAgent?: string;
}

const LOG_DIR = path.resolve(process.cwd(), "logs");
const LOG_FILE_NAMES: Record<LogChannel, string> = {
  debug: "debug.log",
  "ui-runtime": "ui-runtime.log",
};

function ensureLogDirectory(): void {
  fs.mkdirSync(LOG_DIR, { recursive: true });
}

function writeLog(channel: LogChannel, payload: LogPayload): void {
  ensureLogDirectory();
  const entry = {
    timestamp: new Date().toISOString(),
    level: payload.level ?? "info",
    ...payload,
    details: sanitizeForLog(payload.details),
  };
  const formatted = [
    `[${entry.timestamp}] [${entry.level.toUpperCase()}] ${entry.event}`,
    JSON.stringify(entry, null, 2),
    "",
  ].join("\n");
  fs.appendFileSync(path.join(LOG_DIR, LOG_FILE_NAMES[channel]), formatted);
}

function sendJson(
  res: {
    end: (body: string) => void;
    setHeader: (name: string, value: string) => void;
    statusCode: number;
  },
  statusCode: number,
  payload: Record<string, unknown>,
): void {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(payload));
}

function readBody(req: {
  on: (event: string, listener: (...args: unknown[]) => void) => void;
}): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk?: unknown) => {
      if (typeof chunk === "string") body += chunk;
      else if (chunk instanceof Buffer) body += chunk.toString();
    });
    req.on("end", () => resolve(body));
    req.on("error", (error?: unknown) => reject(error));
  });
}

function registerLogRoute(middlewares: {
  use: (path: string, handler: (req: any, res: any) => void) => void;
}): void {
  middlewares.use("/__local/logs/write", async (req, res) => {
    if (req.method !== "POST") {
      sendJson(res, 405, { error: "Method not allowed" });
      return;
    }
    try {
      const raw = await readBody(req);
      const payload = JSON.parse(raw) as {
        channel?: LogChannel;
        clientTimestamp?: string;
        details?: unknown;
        event?: string;
        level?: LogLevel;
        location?: unknown;
        sessionId?: string;
        userAgent?: string;
      };
      if (
        (payload.channel !== "debug" && payload.channel !== "ui-runtime") ||
        typeof payload.event !== "string" ||
        !payload.event.trim()
      ) {
        sendJson(res, 400, { error: "Invalid log payload" });
        return;
      }
      writeLog(payload.channel, {
        source: "client",
        clientTimestamp: payload.clientTimestamp,
        details: payload.details,
        event: payload.event,
        level: payload.level,
        location: payload.location,
        sessionId: payload.sessionId,
        userAgent: payload.userAgent,
      });
      sendJson(res, 200, { success: true });
    } catch (error) {
      sendJson(res, 500, {
        error: error instanceof Error ? error.message : "Internal error",
      });
    }
  });
}

export function saveOutputPlugin(): Plugin {
  const register = (server: {
    middlewares: {
      use: (path: string, handler: (req: any, res: any) => void) => void;
    };
  }) => {
    registerLogRoute(server.middlewares);
  };
  return {
    name: "local-logs",
    configureServer(server) {
      register(server);
    },
    configurePreviewServer(server) {
      register(server);
    },
  };
}
