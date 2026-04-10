import type { GenerationSavePayload } from "../types/studio.ts";
import { StudioPersistenceError } from "./errors/studioErrors.ts";
import { createRequestLogger, logDebug } from "../../../shared/logging/clientLogger.ts";

interface SaveOutputResponse {
  error?: string;
  outputDir?: string;
  success?: boolean;
}

export async function saveGenerationOutput(
  imageDataUrl: string,
  payload: GenerationSavePayload,
): Promise<string | undefined> {
  const requestLogger = createRequestLogger({
    event: "local-api.save-output",
    endpoint: "/api/save-output",
    method: "POST",
    request: {
      imageDataUrl,
      payload,
    },
  });
  let hasLoggedError = false;

  try {
    const response = await fetch("/api/save-output", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        imageDataUrl,
        payload,
      }),
    });

    const responseBody = (await response.json().catch(() => undefined)) as
      | SaveOutputResponse
      | undefined;

    if (!response.ok) {
      hasLoggedError = true;
      requestLogger.error(
        new StudioPersistenceError(
          responseBody?.error || "Failed to save output locally.",
        ),
        {
          response: responseBody,
          status: response.status,
          statusText: response.statusText,
        },
      );
      throw new StudioPersistenceError(
        responseBody?.error || "Failed to save output locally.",
      );
    }

    requestLogger.success({
      outputDir: responseBody?.outputDir,
      response: responseBody,
      status: response.status,
      statusText: response.statusText,
    });

    return responseBody?.outputDir;
  } catch (error) {
    if (!hasLoggedError) {
      requestLogger.error(error);
    }

    throw error;
  }
}

export async function saveGenerationOutputBestEffort(
  imageDataUrl: string,
  payload: GenerationSavePayload,
): Promise<string | undefined> {
  try {
    return await saveGenerationOutput(imageDataUrl, payload);
  } catch (error) {
    logDebug(
      "local-api.save-output.best-effort-failed",
      {
        error,
        payload,
      },
      "warn",
    );
    return undefined;
  }
}
