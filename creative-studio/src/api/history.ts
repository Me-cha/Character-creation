import { api } from "./client.ts";
import type {
  GenerationArtifact,
  GenerationType,
} from "../types/imageGeneration.ts";

export interface HistoryRecord {
  id: string;
  service: "image" | "video" | "audio" | "speech";
  providerId: string;
  providerLabel: string;
  modelId: string;
  modelLabel: string;
  generationType: GenerationType;
  prompt: string;
  negativePrompt?: string | null;
  parameters: Record<string, unknown>;
  artifacts: GenerationArtifact[];
  status: "succeeded" | "failed";
  errorMessage?: string | null;
  durationMs: number;
  characterId?: string | null;
  shotId?: string | null;
  costUsd?: number | null;
  costInr?: number | null;
  inrRate?: number | null;
  pricedBy?: string | null;
  createdAt: string;
}

export interface HistoryQuery {
  service?: "image" | "video" | "audio" | "speech";
  characterId?: string;
  limit?: number;
}

export function fetchHistory(q: HistoryQuery = {}): Promise<HistoryRecord[]> {
  const params = new URLSearchParams();
  if (q.service) params.set("service", q.service);
  if (q.characterId) params.set("characterId", q.characterId);
  if (q.limit != null) params.set("limit", String(q.limit));
  const qs = params.toString();
  return api.get<HistoryRecord[]>(`/history${qs ? `?${qs}` : ""}`);
}
