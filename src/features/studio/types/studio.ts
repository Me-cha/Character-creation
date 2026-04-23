import type {
  GenerationArtifact,
  GenerationArtifactKind,
  GenerationType,
  ParameterValue,
  ProviderId,
} from "../../../types/imageGeneration.ts";

export type ApiKeySource = "browser" | "env" | "missing";

export interface ReferenceImage {
  id: string;
  name: string;
  dataUrl: string;
}

export interface HistoryItem {
  id: string;
  prompt: string;
  artifact: GenerationArtifact;
  providerId: ProviderId;
  providerLabel: string;
  modelId: string;
  modelLabel: string;
  generationType: GenerationType;
  timestamp: number;
  revisedPrompt?: string;
  text?: string;
}

export interface GenerationSavePayload {
  prompt: string;
  provider: ProviderId;
  providerLabel: string;
  model: string;
  modelLabel: string;
  generationType: GenerationType;
  parameters: Record<string, ParameterValue>;
  outputCount: number;
  outputKinds: GenerationArtifactKind[];
  timestamp: string;
}

export interface StudioPersistedState {
  prompt: string;
  negativePrompt?: string;
  providerId: ProviderId;
  modelId: string;
  generationType: GenerationType;
  parameterValues: Record<string, ParameterValue>;
  apiKeys: Partial<Record<ProviderId, string>>;
  referenceImages: ReferenceImage[];
  resultArtifact: GenerationArtifact | null;
  history: HistoryItem[];
  showByok: boolean;
  showHistory: boolean;
}
