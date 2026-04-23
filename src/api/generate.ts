import type {
  GenerationArtifact,
  GenerationType,
  ProviderId,
} from "../types/imageGeneration.ts";
import { api } from "./client.ts";

export interface GenerateApiRequest {
  service: "image" | "video";
  providerId: ProviderId | string;
  modelId: string;
  generationType: GenerationType;
  prompt: string;
  negativePrompt?: string;
  referenceImages: string[];
  parameters: Record<string, string | number | boolean>;
  characterId?: string;
  shotId?: string;
  apiKeyOverride?: string;
}

export interface GenerateApiResponse {
  id: string;
  artifacts: GenerationArtifact[];
  revisedPrompt?: string;
  text?: string;
  outputDir?: string;
  durationMs: number;
}

export function generateMedia(
  req: GenerateApiRequest,
  signal?: AbortSignal,
): Promise<GenerateApiResponse> {
  return api.post<GenerateApiResponse>("/generate", req, signal);
}
