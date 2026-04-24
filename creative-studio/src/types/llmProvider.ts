export type LlmProviderId = "openrouter";

export type LlmUseCase =
  | "prompt-enhancement"
  | "character-dataset-prompts"
  | "character-training-plan"
  | "post-creation-plan";

export interface LlmProviderApiKeyDefinition {
  label: string;
  storageKey: string;
  docsUrl?: string;
}

export interface LlmProviderModelDefinition {
  id: string;
  label: string;
  description?: string;
  supportsUseCases: LlmUseCase[];
  defaultTemperature?: number;
  maxCompletionTokens?: number;
}

export interface LlmProviderDefinition {
  id: LlmProviderId;
  label: string;
  description?: string;
  baseUrl: string;
  apiKey: LlmProviderApiKeyDefinition;
  models: LlmProviderModelDefinition[];
}

export interface LlmProviderCatalog {
  providers: LlmProviderDefinition[];
}
