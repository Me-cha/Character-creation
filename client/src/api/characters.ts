import { api } from "./client.ts";

export interface CharacterInput {
  name: string;
  triggerWord: string;
  concept: string;
  visualStyle: string;
  referenceImageCount?: number;
  targetAspectRatio?: string;
  mustInclude?: string[];
  avoid?: string[];
  preferredBaseModel?: string;
  loraKind?: "image" | "video";
  notes?: string;
  postDefaults?: CharacterPostDefaults;
}

export interface CharacterPostDefaults {
  imageProviderId?: string;
  imageModelId?: string;
  videoProviderId?: string;
  videoModelId?: string;
  defaultVideoGenerationType?:
    | "text-to-video"
    | "image-to-video"
    | "reference-to-video";
  audioProviderId?: string;
  audioModelId?: string;
  speechProviderId?: string;
  speechModelId?: string;
  speechVoiceId?: string;
  defaultAspectRatio?: string;
  defaultReelSeconds?: number;
  defaultVoiceLanguage?: string;
  defaultVoiceStyle?: string;
  defaultCaptionStyle?: string;
  defaultHashtagPack?: string[];
  defaultNegativePrompt?: string;
  defaultLlmModelId?: string;
  costCapUsd?: number;
  loraUrls?: string[];
}

export interface DatasetShot {
  id: string;
  category: string;
  label: string;
  framing: string;
  intent: string;
  basePrompt: string;
  enhancedPrompt?: string;
}

export interface CharacterDatasetPlan {
  characterName: string;
  triggerWord: string;
  targetAspectRatio: string;
  shots: DatasetShot[];
}

export interface CharacterTrainingPlan {
  baseModel: string;
  triggerWord: string;
  captionStrategy: string;
  recommendedRepeats: number;
  recommendedResolution: string;
  notes: string[];
}

export interface CharacterRecord {
  id: string;
  input: CharacterInput;
  datasetPlan: CharacterDatasetPlan;
  trainingPlan: CharacterTrainingPlan;
  characterDir?: string;
  datasetDir?: string;
  createdAt: string;
  updatedAt: string;
}

export const charactersApi = {
  list: () => api.get<CharacterRecord[]>("/characters"),
  get: (id: string) => api.get<CharacterRecord>(`/characters/${id}`),
  create: (input: CharacterInput) =>
    api.post<CharacterRecord>("/characters", input),
  update: (id: string, input: CharacterInput) =>
    api.patch<CharacterRecord>(`/characters/${id}`, input),
  remove: (id: string) => api.del<{ ok: boolean }>(`/characters/${id}`),
};
