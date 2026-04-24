export type ProviderId = "gemini" | "fal" | "openai" | "grok" | "openrouter";

export type GenerationType =
  | "text-to-image"
  | "image-to-image"
  | "image-to-video"
  | "text-to-video"
  | "reference-to-video"
  | "text-to-audio"
  | "image-to-audio"
  | "text-to-speech";

export type GenerationArtifactKind = "image" | "video" | "audio";

export type ParameterValue = string | number | boolean | string[];

export type MediaParameterKind = "image" | "audio" | "video";

export interface ParameterOption {
  value: string;
  label: string;
}

export interface ModelParameterDefinition {
  key: string;
  label: string;
  type: "select" | "number" | "boolean" | "text" | "media" | "media-list";
  description?: string;
  placeholder?: string;
  multiline?: boolean;
  rows?: number;
  group?: "size" | "quality" | "additional";
  defaultValue?: ParameterValue;
  required?: boolean;
  appliesTo?: GenerationType[];
  options?: ParameterOption[];
  min?: number;
  max?: number;
  step?: number;
  /**
   * For "media" / "media-list" parameters: which kind of media this field
   * accepts (drives accept attribute and preview rendering).
   */
  mediaKind?: MediaParameterKind;
  /** HTML accept attribute override for media uploads. */
  accept?: string;
  /** Maximum number of items for "media-list" parameters. */
  maxItems?: number;
}

export interface ProviderApiKeyDefinition {
  label: string;
  envKey: string;
  storageKey: string;
  docsUrl?: string;
}

export interface ImageInputPolicy {
  max: number;
  requiredForTypes: GenerationType[];
}

export interface ProviderModelDefinition {
  id: string;
  label: string;
  description?: string;
  supportsGenerationTypes: GenerationType[];
  defaultGenerationType: GenerationType;
  imageInputs: ImageInputPolicy;
  /**
   * Optional per-task-type backend endpoint override. When present, the
   * backend uses endpoints[generationType] instead of `id`. Lets a single
   * logical model (e.g. Veo 3.1) route T2V and I2V to distinct fal endpoints.
   */
  endpoints?: Partial<Record<GenerationType, string>>;
  parameters: ModelParameterDefinition[];
}

export interface ProviderDefinition {
  id: ProviderId;
  label: string;
  description?: string;
  apiKey: ProviderApiKeyDefinition;
  models: ProviderModelDefinition[];
}

export interface ProviderCatalog {
  providers: ProviderDefinition[];
}

export interface GenerateImageRequest {
  providerId: ProviderId;
  modelId: string;
  generationType: GenerationType;
  prompt: string;
  apiKey: string;
  referenceImages: string[];
  parameters: Record<string, ParameterValue>;
}

export interface ProviderExecutionRequest extends GenerateImageRequest {
  provider: ProviderDefinition;
  model: ProviderModelDefinition;
}

export interface GenerationArtifact {
  kind: GenerationArtifactKind;
  url: string;
  mimeType?: string;
  thumbnailUrl?: string;
}

export interface GenerateImageResult {
  artifact: GenerationArtifact;
  artifacts?: GenerationArtifact[];
  text?: string;
  revisedPrompt?: string;
  providerId: ProviderId;
  modelId: string;
}

export interface ImageProviderClient {
  generate(request: ProviderExecutionRequest): Promise<GenerateImageResult>;
}
