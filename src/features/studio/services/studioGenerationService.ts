import { getErrorMessage } from "../../../shared/errors/getErrorMessage.ts";
import { logDebug } from "../../../shared/logging/clientLogger.ts";
import type {
  GenerateImageRequest,
  GenerationType,
  ProviderDefinition,
  ProviderModelDefinition,
} from "../../../types/imageGeneration.ts";
import type { GenerationSavePayload, HistoryItem } from "../types/studio.ts";
import {
  StudioProviderError,
  StudioValidationError,
} from "./errors/studioErrors.ts";
import { saveGenerationOutputBestEffort } from "./outputPersistenceService.ts";
import { providerCatalogRegistry } from "./providerCatalogRegistry.ts";
import { providerClientFactory } from "./providers/providerClientFactory.ts";

export interface StudioGenerationOutcome {
  historyItem: HistoryItem;
  outputDir?: string;
}

function validateGenerationRequest(
  request: GenerateImageRequest,
  provider: ProviderDefinition,
  model: ProviderModelDefinition,
  generationType: GenerationType,
): void {
  if (!request.prompt.trim()) {
    throw new StudioValidationError("Enter a prompt before generating.");
  }

  if (!model.supportsGenerationTypes.includes(generationType)) {
    throw new StudioValidationError(
      `${model.label} does not support ${generationType}.`,
    );
  }

  if (!request.apiKey.trim()) {
    throw new StudioValidationError(`Add a ${provider.label} API key.`);
  }

  if (
    providerCatalogRegistry.isReferenceImageRequired(model, generationType) &&
    request.referenceImages.length === 0
  ) {
    throw new StudioValidationError(
      `Upload at least one reference image for ${generationType}.`,
    );
  }
}

function createSavePayload(
  request: GenerateImageRequest,
  provider: ProviderDefinition,
  model: ProviderModelDefinition,
  generationType: GenerationType,
): GenerationSavePayload {
  return {
    prompt: request.prompt,
    provider: provider.id,
    providerLabel: provider.label,
    model: model.id,
    modelLabel: model.label,
    generationType,
    parameters: request.parameters,
    timestamp: new Date().toISOString(),
  };
}

export class StudioGenerationService {
  async generate(
    request: GenerateImageRequest,
  ): Promise<StudioGenerationOutcome> {
    const startedAt = Date.now();
    const provider = providerCatalogRegistry.requireProvider(
      request.providerId,
    );
    const model = providerCatalogRegistry.requireModel(
      provider,
      request.modelId,
    );
    const generationType = providerCatalogRegistry.resolveGenerationType(
      model,
      request.generationType,
    );

    validateGenerationRequest(request, provider, model, generationType);

    logDebug("studio.generation.start", {
      generationType,
      modelId: model.id,
      parameters: request.parameters,
      prompt: request.prompt,
      providerId: provider.id,
      referenceImages: request.referenceImages,
    });

    try {
      const client = providerClientFactory.create(provider.id);
      const result = await client.generate({
        ...request,
        prompt: request.prompt.trim(),
        apiKey: request.apiKey.trim(),
        generationType,
        provider,
        model,
      });
      const timestamp = Date.now();
      const historyItem: HistoryItem = {
        id: `${timestamp}`,
        prompt: request.prompt.trim(),
        imageUrl: result.imageUrl,
        providerId: provider.id,
        providerLabel: provider.label,
        modelId: model.id,
        modelLabel: model.label,
        generationType,
        timestamp,
        revisedPrompt: result.revisedPrompt,
        text: result.text,
      };
      const outputDir = await saveGenerationOutputBestEffort(
        result.imageUrl,
        createSavePayload(request, provider, model, generationType),
      );

      logDebug("studio.generation.success", {
        durationMs: Date.now() - startedAt,
        generationType,
        modelId: model.id,
        outputDir,
        providerId: provider.id,
        result,
      });

      return {
        historyItem,
        outputDir,
      };
    } catch (error) {
      logDebug(
        "studio.generation.error",
        {
          durationMs: Date.now() - startedAt,
          error,
          generationType,
          modelId: model.id,
          parameters: request.parameters,
          prompt: request.prompt,
          providerId: provider.id,
          referenceImages: request.referenceImages,
        },
        "error",
      );

      if (error instanceof StudioValidationError) {
        throw error;
      }

      throw new StudioProviderError(
        getErrorMessage(
          error,
          `Failed to generate image with ${provider.label}.`,
        ),
        error,
      );
    }
  }
}

export const studioGenerationService = new StudioGenerationService();
