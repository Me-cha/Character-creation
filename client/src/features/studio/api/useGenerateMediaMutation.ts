import { useMutation } from "@tanstack/react-query";
import { generateMedia } from "../../../api/generate.ts";
import type {
  GenerateImageRequest,
  GenerationArtifact,
  GenerationType,
} from "../../../types/imageGeneration.ts";
import {
  audioProviderCatalogRegistry,
  imageProviderCatalogRegistry,
  speechProviderCatalogRegistry,
  videoProviderCatalogRegistry,
  type ProviderCatalogRegistry,
} from "../services/providerCatalogRegistry.ts";
import type { HistoryItem } from "../types/studio.ts";

export interface StudioGenerationOutcome {
  id: string;
  historyItems: HistoryItem[];
  revisedPrompt?: string;
  text?: string;
}

type ServiceMode = "image" | "video" | "audio" | "speech";

function pickService(generationType: GenerationType): ServiceMode {
  switch (generationType) {
    case "image-to-video":
    case "text-to-video":
    case "reference-to-video":
      return "video";
    case "text-to-audio":
    case "image-to-audio":
      return "audio";
    case "text-to-speech":
      return "speech";
    default:
      return "image";
  }
}

function pickRegistry(generationType: GenerationType): ProviderCatalogRegistry {
  switch (pickService(generationType)) {
    case "video":
      return videoProviderCatalogRegistry;
    case "audio":
      return audioProviderCatalogRegistry;
    case "speech":
      return speechProviderCatalogRegistry;
    default:
      return imageProviderCatalogRegistry;
  }
}

function serializeParameters(
  params: Record<string, string | number | boolean | string[]>,
): Record<string, string | number | boolean | string[]> {
  return Object.fromEntries(
    Object.entries(params).filter(([, v]) => {
      if (v === "" || v === undefined || v === null) return false;
      if (Array.isArray(v) && v.length === 0) return false;
      return true;
    }),
  );
}

async function runGeneration(
  request: GenerateImageRequest,
): Promise<StudioGenerationOutcome> {
  const registry = pickRegistry(request.generationType);
  const provider = registry.requireProvider(request.providerId);
  const model = registry.requireModel(provider, request.modelId);
  const service = pickService(request.generationType);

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
