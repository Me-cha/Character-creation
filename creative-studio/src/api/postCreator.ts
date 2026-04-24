import { api } from "./client.ts";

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

export interface PostCreatorChatSessionRequest {
  characterId?: string | null;
}

export interface PostCreatorChatMessageRequest {
  content: string;
}

export type PostCreatorChatConfirmRequest = Record<string, never>;

export interface PostCreatorChatDraft {
  task: string;
  deliverable: string;
  objective?: string | null;
  personaOverride?: string | null;
  speechEnabled: boolean;
  speechProviderId?: string | null;
  speechModelId?: string | null;
  speechVoiceId?: string | null;
  targetImageProviderId?: string | null;
  targetImageModelId?: string | null;
  targetVideoProviderId?: string | null;
  targetVideoModelId?: string | null;
  referenceUrls: string[];
  referenceAssetUrls: string[];
  referenceImages: string[];
  loraUrls: string[];
  referenceNotes: string[];
  llmProviderId: string;
  llmModelId?: string | null;
  summary: string;
}

export interface PostCreatorChatMessage {
  id: string;
  role: "assistant" | "user";
  kind: "text" | "status" | "plan";
  text: string;
  createdAt: string;
  plan?: PostCreationPlan | null;
}

export interface PostCreatorChatSessionResponse {
  id: string;
  characterId?: string | null;
  status: "idle" | "awaiting_confirmation" | "running" | "completed" | "failed";
  messages: PostCreatorChatMessage[];
  draft?: PostCreatorChatDraft | null;
  errorMessage?: string | null;
  createdAt: string;
  updatedAt: string;
}

export const postCreatorApi = {
  createChatSession: (
    payload: PostCreatorChatSessionRequest,
    signal?: AbortSignal,
  ) =>
    api.post<PostCreatorChatSessionResponse>(
      "/post-creator/chat/sessions",
      payload,
      signal,
    ),
  sendChatMessage: (
    sessionId: string,
    payload: PostCreatorChatMessageRequest,
    signal?: AbortSignal,
  ) =>
    api.post<PostCreatorChatSessionResponse>(
      `/post-creator/chat/sessions/${sessionId}/messages`,
      payload,
      signal,
    ),
  confirmChatSession: (
    sessionId: string,
    payload: PostCreatorChatConfirmRequest,
    signal?: AbortSignal,
  ) =>
    api.post<PostCreatorChatSessionResponse>(
      `/post-creator/chat/sessions/${sessionId}/confirm`,
      payload,
      signal,
    ),
  streamUrl: (sessionId: string) =>
    `/api/post-creator/chat/sessions/${sessionId}/stream`,
};
