import type { GenerationType } from "../types/imageGeneration.ts";
import { api } from "./client.ts";

export interface EnhancePromptRequest {
  prompt: string;
  negativePrompt?: string;
  generationType: GenerationType;
  parameters: Record<string, string | number | boolean | string[]>;
  referenceImageCount?: number;
  targetProviderId?: string;
  targetModelId?: string;
  llmProviderId?: string;
  llmModelId?: string;
  useCase?: string;
  apiKeyOverride?: string;
}

export interface EnhancePromptResponse {
  prompt: string;
  providerId: string;
  modelId: string;
  rawResponse?: string;
}

export function enhancePrompt(
  req: EnhancePromptRequest,
  signal?: AbortSignal,
): Promise<EnhancePromptResponse> {
  return api.post<EnhancePromptResponse>("/prompts/enhance", req, signal);
}
