import { getModelById, getProviderById, isReferenceImageRequired } from './providerRegistry';
import { FalProviderClient } from './providers/falProvider';
import { GeminiProviderClient } from './providers/geminiProvider';
import { GrokProviderClient } from './providers/grokProvider';
import { OpenAIProviderClient } from './providers/openaiProvider';
import type {
  GenerateImageRequest,
  GenerateImageResult,
  ImageProviderClient,
  ProviderId,
} from '../types/imageGeneration';

const providerClients: Record<ProviderId, ImageProviderClient> = {
  gemini: new GeminiProviderClient(),
  fal: new FalProviderClient(),
  openai: new OpenAIProviderClient(),
  grok: new GrokProviderClient(),
};

export async function generateImage(
  request: GenerateImageRequest,
): Promise<GenerateImageResult> {
  const provider = getProviderById(request.providerId);

  if (!provider) {
    throw new Error(`Unknown provider: ${request.providerId}`);
  }

  const model = getModelById(provider, request.modelId);

  if (!model) {
    throw new Error(`Unknown model ${request.modelId} for ${provider.label}.`);
  }

  if (!model.supportsGenerationTypes.includes(request.generationType)) {
    throw new Error(`${model.label} does not support ${request.generationType}.`);
  }

  if (!request.apiKey.trim()) {
    throw new Error(`Missing API key for ${provider.label}.`);
  }

  if (
    isReferenceImageRequired(model, request.generationType) &&
    request.referenceImages.length === 0
  ) {
    throw new Error(`Upload at least one reference image for ${request.generationType}.`);
  }

  return providerClients[provider.id].generate({
    ...request,
    apiKey: request.apiKey.trim(),
    provider,
    model,
  });
}