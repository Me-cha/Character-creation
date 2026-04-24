/**
 * Backend-backed prompt enhancement. Thin wrapper over /api/prompts/enhance.
 */
import { enhancePrompt as apiEnhancePrompt } from "../../../api/prompts.ts";
import type { GenerationType } from "../../../types/imageGeneration.ts";

export interface PromptEnhancementRequest {
  prompt: string;
  negativePrompt?: string;
  generationType: GenerationType;
  parameters?: Record<string, string | number | boolean | string[]>;
  referenceImageCount?: number;
  targetProviderId?: string;
  targetModelId?: string;
  llmProviderId?: string;
  llmModelId?: string;
  apiKey?: string;
  useCase?:
    | "prompt-enhancement"
    | "character-dataset-prompts"
    | "character-training-plan";
}

export interface PromptEnhancementResult {
  prompt: string;
  providerId: string;
  modelId: string;
  rawResponse?: string;
}

export class PromptEnhancementService {
  async enhancePrompt(
    req: PromptEnhancementRequest,
  ): Promise<PromptEnhancementResult> {
    return apiEnhancePrompt({
      prompt: req.prompt,
      negativePrompt: req.negativePrompt,
      generationType: req.generationType,
      parameters: req.parameters ?? {},
      referenceImageCount: req.referenceImageCount ?? 0,
      targetProviderId: req.targetProviderId,
      targetModelId: req.targetModelId,
      llmProviderId: req.llmProviderId ?? "openrouter",
      llmModelId: req.llmModelId,
      useCase: req.useCase ?? "prompt-enhancement",
      apiKeyOverride: req.apiKey,
    });
  }
}

export const promptEnhancementService = new PromptEnhancementService();
