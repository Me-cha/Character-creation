import fs from "fs";
import path from "path";
import type { Plugin } from "vite";
import { sanitizeForLog } from "../shared/logging/sanitizeForLog.ts";

type LocalLogChannel = "debug" | "ui-runtime";
type LocalLogLevel = "debug" | "info" | "warn" | "error";

interface LocalLogPayload {
  clientTimestamp?: string;
  details?: unknown;
  event: string;
  level?: LocalLogLevel;
  location?: unknown;
  sessionId?: string;
  source: "client" | "server";
  userAgent?: string;
}

const LOG_DIR = path.resolve(process.cwd(), "logs");
const LOG_FILE_NAMES: Record<LocalLogChannel, string> = {
  debug: "debug.log",
  "ui-runtime": "ui-runtime.log",
};

function ensureLogDirectory(): void {
  fs.mkdirSync(LOG_DIR, { recursive: true });
}

function writeLog(channel: LocalLogChannel, payload: LocalLogPayload): void {
  ensureLogDirectory();

  const entry = {
    timestamp: new Date().toISOString(),
    level: payload.level ?? "info",
    ...payload,
    details: sanitizeForLog(payload.details),
  };
  const formattedEntry = [
    `[${entry.timestamp}] [${entry.level.toUpperCase()}] ${entry.event}`,
    JSON.stringify(entry, null, 2),
    "",
  ].join("\n");

  fs.appendFileSync(path.join(LOG_DIR, LOG_FILE_NAMES[channel]), formattedEntry);
}

function writeServerDebugLog(
  event: string,
  details?: unknown,
  level: LocalLogLevel = "info",
): void {
  writeLog("debug", {
    source: "server",
    event,
    level,
    details,
  });
}

function sendJson(
  res: { end: (body: string) => void; setHeader: (name: string, value: string) => void; statusCode: number },
  statusCode: number,
  payload: Record<string, unknown>,
): void {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(payload));
}

function readRequestBody(req: { on: (event: string, listener: (...args: unknown[]) => void) => void }): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = "";

    req.on("data", (chunk?: unknown) => {
      if (typeof chunk === "string") {
        body += chunk;
        return;
      }

      if (chunk instanceof Buffer) {
        body += chunk.toString();
      }
    });

    req.on("end", () => {
      resolve(body);
    });

    req.on("error", (error?: unknown) => {
      reject(error);
    });
  });
}

function parseJsonBody<T>(body: string): T {
  return JSON.parse(body) as T;
}

function registerLocalApiRoutes(middlewares: { use: (path: string, handler: (req: any, res: any) => void) => void }): void {
  middlewares.use("/api/logs/write", async (req, res) => {
    if (req.method !== "POST") {
      sendJson(res, 405, { error: "Method not allowed" });
      return;
    }

    try {
      const body = await readRequestBody(req);
      const payload = parseJsonBody<{
        channel?: LocalLogChannel;
        clientTimestamp?: string;
        details?: unknown;
        event?: string;
        level?: LocalLogLevel;
        location?: unknown;
        sessionId?: string;
        userAgent?: string;
      }>(body);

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
      writeServerDebugLog("local-api.logs.write.failed", { error }, "error");
      sendJson(res, 500, {
        error: error instanceof Error ? error.message : "Internal error",
      });
    }
  });

  middlewares.use("/api/save-output", (req, res) => {
    if (req.method !== "POST") {
      sendJson(res, 405, { error: "Method not allowed" });
      return;
    }

    void (async () => {
      try {
        const body = await readRequestBody(req);
        const { imageDataUrl, payload } = parseJsonBody<{
          imageDataUrl?: string;
          payload?: Record<string, unknown>;
        }>(body);

        writeServerDebugLog("local-api.save-output.request.received", {
          payload,
          imageDataUrl,
        });

        if (!imageDataUrl || !payload) {
          sendJson(res, 400, { error: "Missing imageDataUrl or payload" });
          return;
        }

        const now = new Date();
        const timestamp = now
          .toISOString()
          .replace(/[:.]/g, "-")
          .replace("T", "_")
          .replace("Z", "");

        const outputDir = path.resolve(process.cwd(), "output", timestamp);
        fs.mkdirSync(outputDir, { recursive: true });

        const savedImageFile = await saveGeneratedImage(outputDir, imageDataUrl);

        payload.imageUrl = imageDataUrl;
        payload.savedImageFile = savedImageFile;

        fs.writeFileSync(
          path.join(outputDir, "payload.json"),
          JSON.stringify(payload, null, 2),
        );

        writeServerDebugLog("local-api.save-output.request.completed", {
          outputDir,
          payload,
          savedImageFile,
        });

        sendJson(res, 200, { success: true, outputDir });
      } catch (err) {
        writeServerDebugLog("local-api.save-output.request.failed", { error: err }, "error");
        sendJson(res, 500, {
          error: err instanceof Error ? err.message : "Internal error",
        });
      }
    })();
  });
}

function getExtensionFromContentType(
  contentType: string | null | undefined,
): string | undefined {
  const normalizedContentType = contentType
    ?.split(";")[0]
    ?.trim()
    .toLowerCase();

  switch (normalizedContentType) {
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    case "image/gif":
      return "gif";
    case "image/avif":
      return "avif";
    default:
      return undefined;
  }
}

function getExtensionFromUrl(imageUrl: string): string | undefined {
  try {
    const urlPath = new URL(imageUrl).pathname;
    const extension = path.extname(urlPath).replace(/^\./, "").toLowerCase();
    return extension || undefined;
  } catch {
    return undefined;
  }
}

async function saveGeneratedImage(
  outputDir: string,
  imageDataUrl: string,
): Promise<string> {
  const base64Match = imageDataUrl.match(/^data:image\/(\w+);base64,(.+)$/);

  if (base64Match) {
    const extension = base64Match[1] === "jpeg" ? "jpg" : base64Match[1];
    const imageBuffer = Buffer.from(base64Match[2], "base64");
    const fileName = `generated.${extension}`;

    fs.writeFileSync(path.join(outputDir, fileName), imageBuffer);
    return fileName;
  }

  if (
    imageDataUrl.startsWith("http://") ||
    imageDataUrl.startsWith("https://")
  ) {
    writeServerDebugLog("local-api.save-output.download.start", {
      imageDataUrl,
    });

    const response = await fetch(imageDataUrl);

    if (!response.ok) {
      writeServerDebugLog(
        "local-api.save-output.download.failed",
        {
          imageDataUrl,
          status: response.status,
          statusText: response.statusText,
        },
        "error",
      );
      throw new Error(
        `Failed to download generated image: ${response.status} ${response.statusText}`,
      );
    }

    const extension =
      getExtensionFromContentType(response.headers.get("content-type")) ??
      getExtensionFromUrl(imageDataUrl) ??
      "jpg";
    const imageBuffer = Buffer.from(await response.arrayBuffer());
    const fileName = `generated.${extension}`;

    fs.writeFileSync(path.join(outputDir, fileName), imageBuffer);
    writeServerDebugLog("local-api.save-output.download.completed", {
      contentType: response.headers.get("content-type"),
      fileName,
      imageDataUrl,
      status: response.status,
    });
    return fileName;
  }

  throw new Error("Unsupported image payload format.");
}

export function saveOutputPlugin(): Plugin {
  const register = (server: { middlewares: { use: (path: string, handler: (req: any, res: any) => void) => void } }) => {
    registerLocalApiRoutes(server.middlewares);
  };

  return {
    name: "save-output",
    configureServer(server) {
      register(server);
    },
    configurePreviewServer(server) {
      register(server);
    },
  };
}
