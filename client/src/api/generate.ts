import type {
  GenerationArtifact,
  GenerationType,
  ProviderId,
} from "../types/imageGeneration.ts";
import { api } from "./client.ts";

export interface GenerateApiRequest {
  service: "image" | "video" | "audio" | "speech";
  providerId: ProviderId | string;
  modelId: string;
  generationType: GenerationType;
  prompt: string;
  negativePrompt?: string;
  referenceImages: string[];
  parameters: Record<string, string | number | boolean | string[]>;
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
  costUsd?: number | null;
  costInr?: number | null;
  inrRate?: number | null;
}

export type GenerationJobStatus = "queued" | "running" | "succeeded" | "failed";

export interface GenerationJob {
  id: string;
  service: "image" | "video" | "audio" | "speech";
  providerId: string;
  modelId: string;
  generationType: GenerationType;
  prompt: string;
  status: GenerationJobStatus;
  errorMessage?: string | null;
  artifacts?: GenerationArtifact[];
  resultId?: string;
  durationMs?: number;
  costUsd?: number | null;
  costInr?: number | null;
  inrRate?: number | null;
  createdAt?: string;
  startedAt?: string;
  completedAt?: string;
}

export interface EnqueuedJob {
  id: string;
  status: GenerationJobStatus;
}

export function enqueueGeneration(
  req: GenerateApiRequest,
  signal?: AbortSignal,
): Promise<EnqueuedJob> {
  return api.post<EnqueuedJob>("/generate", req, signal);
}

export function fetchGenerationJob(
  jobId: string,
  signal?: AbortSignal,
): Promise<GenerationJob> {
  return api.get<GenerationJob>(`/generate/jobs/${jobId}`, signal);
}

export function listActiveGenerationJobs(
  signal?: AbortSignal,
): Promise<GenerationJob[]> {
  return api.get<GenerationJob[]>("/generate/jobs?active=true", signal);
}

export async function generateMedia(
  req: GenerateApiRequest,
  signal?: AbortSignal,
  options?: {
    pollIntervalMs?: number;
    onProgress?: (job: GenerationJob) => void;
  },
): Promise<GenerateApiResponse> {
  const { pollIntervalMs = 2000, onProgress } = options ?? {};
  const enq = await enqueueGeneration(req, signal);

  while (true) {
    if (signal?.aborted) throw new DOMException("aborted", "AbortError");
    const job = await fetchGenerationJob(enq.id, signal);
    onProgress?.(job);
    if (job.status === "succeeded") {
      return {
        id: job.resultId ?? job.id,
        artifacts: job.artifacts ?? [],
        durationMs: job.durationMs ?? 0,
        costUsd: job.costUsd ?? null,
        costInr: job.costInr ?? null,
        inrRate: job.inrRate ?? null,
      };
    }
    if (job.status === "failed") {
      throw new Error(job.errorMessage || "Generation failed.");
    }
    await new Promise((r) => setTimeout(r, pollIntervalMs));
  }
}
