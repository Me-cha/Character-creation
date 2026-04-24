import { api } from "./client.ts";

export interface PostCreatorPlanRequest {
  characterId: string;
  task: string;
  deliverable: string;
  channels?: string[];
  objective?: string;
  personaOverride?: string;
  voiceModel?: string;
  referenceUrls?: string[];
  referenceImages?: string[];
  referenceNotes?: string[];
  llmProviderId?: string;
  llmModelId?: string;
  apiKeyOverride?: string;
}

export interface PostAssetPrompt {
  label: string;
  service: "image" | "video" | "audio" | "speech";
  generationType: string;
  aspectRatio?: string | null;
  durationSec?: number | null;
  prompt: string;
  notes?: string | null;
}

export interface PostStoryboardBeat {
  order: number;
  title: string;
  beat: string;
  visualDirection: string;
  onScreenText?: string | null;
  voiceoverLine?: string | null;
}

export interface PostCreationPlan {
  userIntent: string;
  recommendedFormat: string;
  conceptTitle: string;
  audience: string;
  creativeDirection: string;
  hook: string;
  caption: string;
  hashtags: string[];
  voiceoverScript?: string | null;
  referenceStrategy: string[];
  storyboard: PostStoryboardBeat[];
  assetPrompts: PostAssetPrompt[];
  productionChecklist: string[];
  nextActions: string[];
}

export interface PostCreatorPlanResponse {
  characterId: string;
  providerId: string;
  modelId: string;
  plan: PostCreationPlan;
  rawResponse?: string | null;
}

export const postCreatorApi = {
  plan: (payload: PostCreatorPlanRequest, signal?: AbortSignal) =>
    api.post<PostCreatorPlanResponse>("/post-creator/plan", payload, signal),
};
