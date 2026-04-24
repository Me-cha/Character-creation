import { api } from "./client.ts";

export interface LoraJobRecord {
  id: string;
  datasetId: string;
  characterId: string;
  kind: "image" | "video";
  provider: string;
  trainingEndpoint: string;
  falRequestId?: string | null;
  status:
    | "queued"
    | "uploading"
    | "in_progress"
    | "succeeded"
    | "failed"
    | "cancelled";
  progress: number;
  resultUrl?: string | null;
  resultMeta?: Record<string, unknown>;
  logs: string[];
  errorMessage?: string | null;
  createdAt: string;
  updatedAt: string;
  startedAt?: string | null;
  completedAt?: string | null;
}

export const jobsApi = {
  list: () => api.get<LoraJobRecord[]>("/jobs"),
  get: (id: string) => api.get<LoraJobRecord>(`/jobs/${id}`),
  startLora: (datasetId: string, trainingEndpoint?: string) =>
    api.post<LoraJobRecord>("/jobs/lora", { datasetId, trainingEndpoint }),
  streamUrl: (id: string) => `/api/jobs/${id}/stream`,
};
