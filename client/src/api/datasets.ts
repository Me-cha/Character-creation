import { api } from "./client.ts";

export interface DatasetShotEntry {
  id: string;
  label: string;
  category: string;
  prompt: string;
  imagePath?: string | null;
  imageUrl?: string | null;
  imageS3Key?: string | null;
  caption?: string | null;
  approved: boolean;
  generationId?: string | null;
}

export interface DatasetRecord {
  id: string;
  characterId: string;
  triggerWord: string;
  loraKind: "image" | "video";
  folderPath?: string | null;
  characterSheetUrl?: string | null;
  zipPath?: string | null;
  zipUrl?: string | null;
  zipS3Key?: string | null;
  zipParts: string[];
  zipPartUrls?: {
    path?: string | null;
    url?: string | null;
    s3Key?: string | null;
    bytes?: number | null;
  }[];
  zipSizeBytes?: number | null;
  shots: DatasetShotEntry[];
  status:
    | "building"
    | "packaging"
    | "ready"
    | "training"
    | "trained"
    | "failed";
  errorMessage?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AttachShotPayload {
  shotId: string;
  generationId?: string;
  imageUrl?: string;
  caption?: string;
  approved?: boolean;
}

export const datasetsApi = {
  ensure: (characterId: string) =>
    api.post<DatasetRecord>(`/datasets/by-character/${characterId}`),
  get: (datasetId: string) => api.get<DatasetRecord>(`/datasets/${datasetId}`),
  attachShot: (datasetId: string, payload: AttachShotPayload) =>
    api.post<DatasetRecord>(`/datasets/${datasetId}/shots`, payload),
  package: (datasetId: string) =>
    api.post<DatasetRecord>(`/datasets/${datasetId}/package`),
  archiveUrl: (datasetId: string) => `/api/datasets/${datasetId}/archive`,
};
