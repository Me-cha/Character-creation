import { useMutation } from "@tanstack/react-query";
import { generateMedia } from "../../../api/generate.ts";
import type {
  GenerateImageRequest,
  GenerationArtifact,
} from "../../../types/imageGeneration.ts";
import {
  imageProviderCatalogRegistry,
  videoProviderCatalogRegistry,
} from "../services/providerCatalogRegistry.ts";
import type { HistoryItem } from "../types/studio.ts";

export interface StudioGenerationOutcome {
  id: string;
  historyItems: HistoryItem[];
  revisedPrompt?: string;
  text?: string;
}

function pickRegistry(generationType: GenerateImageRequest["generationType"]) {
  return generationType === "image-to-video" ||
    generationType === "text-to-video"
    ? videoProviderCatalogRegistry
    : imageProviderCatalogRegistry;
}

function serializeParameters(
  params: Record<string, string | number | boolean>,
): Record<string, string | number | boolean> {
  return Object.fromEntries(
    Object.entries(params).filter(
      ([, v]) => v !== "" && v !== undefined && v !== null,
    ),
  );
}

async function runGeneration(
  request: GenerateImageRequest,
): Promise<StudioGenerationOutcome> {
  const registry = pickRegistry(request.generationType);
  const provider = registry.requireProvider(request.providerId);
  const model = registry.requireModel(provider, request.modelId);
  const service: "image" | "video" =
    request.generationType === "image-to-video" ||
    request.generationType === "text-to-video"
      ? "video"
      : "image";

  const response = await generateMedia({
    service,
    providerId: request.providerId,
    modelId: request.modelId,
    generationType: request.generationType,
    prompt: request.prompt,
    referenceImages: request.referenceImages,
    parameters: serializeParameters(request.parameters),
    apiKeyOverride: request.apiKey?.trim() || undefined,
  });

  const now = Date.now();
  const historyItems: HistoryItem[] = response.artifacts.map(
    (artifact: GenerationArtifact, index: number) => ({
      id: `${response.id}-${index}`,
      prompt: request.prompt,
      artifact,
      providerId: request.providerId,
      providerLabel: provider.label,
      modelId: request.modelId,
      modelLabel: model.label,
      generationType: request.generationType,
      timestamp: now + index,
      revisedPrompt: response.revisedPrompt,
      text: response.text,
    }),
  );

  return {
    id: response.id,
    historyItems,
    revisedPrompt: response.revisedPrompt,
    text: response.text,
  };
}

export function useGenerateMediaMutation() {
  return useMutation<StudioGenerationOutcome, Error, GenerateImageRequest>({
    mutationKey: ["studio", "generate-media"],
    mutationFn: (request) => runGeneration(request),
  });
}
