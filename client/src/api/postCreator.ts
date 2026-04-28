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
  llmModelId?: string | null;
  attachments?: Record<string, unknown>[];
  artifactIds?: string[];
  referenceIds?: string[];
  metadata?: Record<string, unknown>;
}

export interface PostCreatorChatConfirmRequest {
  llmModelId?: string;
}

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
  targetVideoGenerationType?:
    | "text-to-video"
    | "image-to-video"
    | "reference-to-video"
    | null;
  referenceUrls: string[];
  referenceAssetUrls: string[];
  referenceImages: string[];
  loraUrls: string[];
  referenceNotes: string[];
  llmProviderId: string;
  llmModelId?: string | null;
  summary: string;
}

export interface PostCreatorAskUserPrompt {
  question: string;
  choices: string[];
  context?: string | null;
}

export interface PostCreatorChatMessage {
  id: string;
  role: "assistant" | "user";
  kind: "text" | "status" | "plan" | "package" | "ask_user";
  text: string;
  createdAt: string;
  plan?: PostCreationPlan | null;
  postPackage?: PostAgentPackage | null;
  askUser?: PostCreatorAskUserPrompt | null;
  attachments?: Record<string, unknown>[];
  artifactIds?: string[];
  referenceIds?: string[];
  metadata?: Record<string, unknown>;
}

export interface PostCreatorChatSessionResponse {
  id: string;
  characterId?: string | null;
  currentRunId?: string | null;
  openRouterSessionId?: string | null;
  title?: string | null;
  status:
    | "idle"
    | "awaiting_confirmation"
    | "running"
    | "awaiting_user"
    | "completed"
    | "failed"
    | "canceled";
  messages: PostCreatorChatMessage[];
  draft?: PostCreatorChatDraft | null;
  workingBrief?: Record<string, unknown>;
  errorMessage?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PostCreatorChatSessionSummary {
  id: string;
  characterId?: string | null;
  characterName?: string | null;
  status: string;
  title: string;
  preview: string;
  messageCount: number;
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
  listChatSessions: (characterId?: string, signal?: AbortSignal) => {
    const query = characterId
      ? `?characterId=${encodeURIComponent(characterId)}`
      : "";
    return api.get<PostCreatorChatSessionSummary[]>(
      `/post-creator/chat/sessions${query}`,
      signal,
    );
  },
  getChatSession: (sessionId: string, signal?: AbortSignal) =>
    api.get<PostCreatorChatSessionResponse>(
      `/post-creator/chat/sessions/${sessionId}`,
      signal,
    ),
  deleteChatSession: (sessionId: string, signal?: AbortSignal) =>
    api.del<{ ok: boolean }>(
      `/post-creator/chat/sessions/${sessionId}`,
      signal,
    ),
  deleteAllChatSessionsExceptLatest: (signal?: AbortSignal) =>
    api.del<{ deleted: number }>(
      `/post-creator/chat/sessions?keepLatest=true`,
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
  startAgentRun: (
    sessionId: string,
    payload: PostAgentRunRequest,
    signal?: AbortSignal,
  ) =>
    api.post<PostAgentRunResponse>(
      `/post-creator/chat/sessions/${sessionId}/run`,
      payload,
      signal,
    ),
  getAgentRun: (runId: string, signal?: AbortSignal) =>
    api.get<PostAgentRunResponse>(`/post-creator/runs/${runId}`, signal),
  cancelAgentRun: (runId: string, signal?: AbortSignal) =>
    api.post<PostAgentRunResponse>(
      `/post-creator/runs/${runId}/cancel`,
      {},
      signal,
    ),
  resumeAgentRun: (
    runId: string,
    payload: PostAgentRunResumeRequest,
    signal?: AbortSignal,
  ) =>
    api.post<PostAgentRunResponse>(
      `/post-creator/runs/${runId}/resume`,
      payload,
      signal,
    ),
  regenerateAgentStep: (runId: string, stepId: string, signal?: AbortSignal) =>
    api.post<PostAgentRunResponse>(
      `/post-creator/runs/${runId}/steps/${stepId}/regenerate`,
      {},
      signal,
    ),
  agentRunStreamUrl: (runId: string) =>
    `/api/post-creator/runs/${runId}/stream`,
  listAgentPackages: (characterId?: string, signal?: AbortSignal) => {
    const query = characterId
      ? `?characterId=${encodeURIComponent(characterId)}`
      : "";
    return api.get<PostAgentPackageRecord[]>(
      `/post-creator/packages${query}`,
      signal,
    );
  },
};

// ---------------------------------------------------------------------------
// Agent types (Phase 2+)
// ---------------------------------------------------------------------------

export interface PostAgentRunRequest {
  prompt: string;
  characterId?: string | null;
  llmModelId?: string | null;
  referenceUrls?: string[];
  notes?: string | null;
}

export interface PostAgentRunResumeRequest {
  reply: string;
}

export interface PostAgentArtifact {
  kind: "image" | "video" | "audio";
  url: string;
  mimeType?: string | null;
  thumbnailUrl?: string | null;
  localPath?: string | null;
}

export interface PostAgentStep {
  id: string;
  tool: string;
  description?: string;
  args?: Record<string, unknown>;
  dependsOn?: string[];
  optional?: boolean;
}

export interface PostAgentPlan {
  goal: string;
  deliverable: string;
  aspectRatio?: string | null;
  durationSec?: number | null;
  caption?: string;
  hashtags?: string[];
  voiceoverScript?: string | null;
  storyboard?: Record<string, unknown>[];
  steps: PostAgentStep[];
  notes?: string[];
}

export type AgentStepStatus =
  | "pending"
  | "running"
  | "awaiting_user"
  | "succeeded"
  | "failed"
  | "skipped";

export type AgentRunStatus =
  | "planning"
  | "executing"
  | "awaiting_user"
  | "completed"
  | "failed"
  | "canceled";

export interface PostAgentStepState {
  id: string;
  tool: string;
  status: AgentStepStatus;
  args?: Record<string, unknown>;
  resolvedArgs?: Record<string, unknown>;
  result?: Record<string, unknown> | null;
  artifacts?: PostAgentArtifact[];
  durationMs?: number | null;
  costUsd?: number | null;
  startedAt?: string | null;
  finishedAt?: string | null;
  errorMessage?: string | null;
  retryOf?: string | null;
}

export interface PostAgentPackage {
  deliverable: string;
  aspectRatio?: string | null;
  media: PostAgentArtifact[];
  caption: string;
  captionVariants?: string[];
  hashtags?: string[];
  altText?: string | null;
  safeArea?: string | null;
  voiceoverScript?: string | null;
}

export interface PostAgentRunResponse {
  runId: string;
  sessionId: string;
  status: AgentRunStatus;
  characterId?: string | null;
  llmModelId: string;
  plan?: PostAgentPlan | null;
  stepStates: PostAgentStepState[];
  result?: PostAgentPackage | null;
  errorMessage?: string | null;
  costUsdTotal: number;
  createdAt: string;
  updatedAt: string;
}

export interface PostAgentPackageRecord extends PostAgentPackage {
  id: string;
  runId: string;
  characterId?: string | null;
  createdAt: string;
}

export type PostAgentEventType =
  | "reasoning"
  | "tool_call"
  | "tool_result"
  | "ask_user"
  | "plan"
  | "status"
  | "final"
  | "error";

export interface PostAgentEvent {
  type: PostAgentEventType;
  stepId?: string | null;
  tool?: string | null;
  text?: string | null;
  args?: Record<string, unknown> | null;
  result?: Record<string, unknown> | null;
  error?: string | null;
  plan?: PostAgentPlan | null;
  status?: AgentRunStatus | null;
  package?: PostAgentPackage | null;
  createdAt: string;
}
