import type { GenerationSavePayload } from "../types/studio.ts";
import { StudioPersistenceError } from "./errors/studioErrors.ts";

interface SaveOutputResponse {
  error?: string;
  outputDir?: string;
  success?: boolean;
}

export async function saveGenerationOutput(
  imageDataUrl: string,
  payload: GenerationSavePayload,
): Promise<string | undefined> {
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
    throw new StudioPersistenceError(
      responseBody?.error || "Failed to save output locally.",
    );
  }

  return responseBody?.outputDir;
}

export async function saveGenerationOutputBestEffort(
  imageDataUrl: string,
  payload: GenerationSavePayload,
): Promise<string | undefined> {
  try {
    return await saveGenerationOutput(imageDataUrl, payload);
  } catch (error) {
    console.warn("Unable to persist generated output locally.", error);
    return undefined;
  }
}
