import {
  audioProviderCatalog,
  imageProviderCatalog,
  mediaProviderCatalog,
  speechProviderCatalog,
  videoProviderCatalog,
} from "../../../config/providers/index.ts";
import type {
  GenerationType,
  ModelParameterDefinition,
  ParameterValue,
  ProviderCatalog,
  ProviderDefinition,
  ProviderId,
  ProviderModelDefinition,
} from "../../../types/imageGeneration.ts";
import { StudioConfigurationError } from "./errors/studioErrors.ts";

export const generationTypeLabels: Record<GenerationType, string> = {
  "text-to-image": "Text to Image",
  "image-to-image": "Image to Image",
  "image-to-video": "Image to Video",
  "text-to-video": "Text to Video",
  "reference-to-video": "Reference to Video",
  "text-to-audio": "Text to Audio",
  "image-to-audio": "Image to Audio",
  "text-to-speech": "Text to Speech",
};

function getDefaultParameterValue(
  parameter: ModelParameterDefinition,
): ParameterValue {
  if (parameter.defaultValue !== undefined) {
    return parameter.defaultValue;
  }

  switch (parameter.type) {
    case "boolean":
      return false;
    case "number":
      return 0;
    case "media-list":
      return [];
    default:
      return "";
  }
}

function isParameterValueCompatible(
  parameter: ModelParameterDefinition,
  value: ParameterValue | undefined,
): value is ParameterValue {
  if (value === undefined) {
    return false;
  }

  switch (parameter.type) {
    case "select":
      return (
        typeof value === "string" &&
        !!parameter.options?.some((option) => option.value === value)
      );
    case "boolean":
      return typeof value === "boolean";
    case "number":
      return (
        typeof value === "number" &&
        Number.isFinite(value) &&
        (parameter.min === undefined || value >= parameter.min) &&
        (parameter.max === undefined || value <= parameter.max)
      );
    case "media-list":
      return (
        Array.isArray(value) &&
        value.every((item) => typeof item === "string") &&
        (parameter.maxItems === undefined || value.length <= parameter.maxItems)
      );
    case "media":
    case "text":
      return typeof value === "string";
    default:
      return false;
  }
}

export class ProviderCatalogRegistry {
  constructor(
    private readonly catalog: ProviderCatalog,
    private readonly domainLabel = "media",
  ) {}

  listProviders(): ProviderDefinition[] {
    return this.catalog.providers;
  }

  getDefaultProvider(): ProviderDefinition {
    const [provider] = this.catalog.providers;

    if (!provider) {
      throw new StudioConfigurationError(
        `No ${this.domainLabel} generation providers are configured.`,
      );
    }

    return provider;
  }

  getProviderById(providerId: ProviderId): ProviderDefinition | undefined {
    return this.catalog.providers.find(
      (provider) => provider.id === providerId,
    );
  }

  requireProvider(providerId: ProviderId): ProviderDefinition {
    const provider = this.getProviderById(providerId);

    if (!provider) {
      throw new StudioConfigurationError(`Unknown provider: ${providerId}`);
    }

    return provider;
  }

  getModelById(
    provider: ProviderDefinition,
    modelId: string,
  ): ProviderModelDefinition | undefined {
    return provider.models.find((model) => model.id === modelId);
  }

  requireModel(
    provider: ProviderDefinition,
    modelId: string,
  ): ProviderModelDefinition {
    const model = this.getModelById(provider, modelId);

    if (!model) {
      throw new StudioConfigurationError(
        `Unknown model ${modelId} for ${provider.label}.`,
      );
    }

    return model;
  }

  resolveGenerationType(
    model: ProviderModelDefinition,
    generationType: GenerationType,
  ): GenerationType {
    return model.supportsGenerationTypes.includes(generationType)
      ? generationType
      : model.defaultGenerationType;
  }

  getVisibleParameters(
    model: ProviderModelDefinition,
    generationType: GenerationType,
  ): ModelParameterDefinition[] {
    return model.parameters.filter(
      (parameter) =>
        !parameter.appliesTo || parameter.appliesTo.includes(generationType),
    );
  }

  getDefaultParameterValues(
    model: ProviderModelDefinition,
    generationType: GenerationType,
    existingValues: Record<string, ParameterValue> = {},
  ): Record<string, ParameterValue> {
    return this.getVisibleParameters(model, generationType).reduce<
      Record<string, ParameterValue>
    >((accumulator, parameter) => {
      const existingValue = existingValues[parameter.key];
      accumulator[parameter.key] = isParameterValueCompatible(
        parameter,
        existingValue,
      )
        ? existingValue
        : getDefaultParameterValue(parameter);
      return accumulator;
    }, {});
  }

  isReferenceImageRequired(
    model: ProviderModelDefinition,
    generationType: GenerationType,
  ): boolean {
    return model.imageInputs.requiredForTypes.includes(generationType);
  }
}

export const imageProviderCatalogRegistry = new ProviderCatalogRegistry(
  imageProviderCatalog,
  "image",
);

export const videoProviderCatalogRegistry = new ProviderCatalogRegistry(
  videoProviderCatalog,
  "video",
);

export const audioProviderCatalogRegistry = new ProviderCatalogRegistry(
  audioProviderCatalog,
  "audio",
);

export const speechProviderCatalogRegistry = new ProviderCatalogRegistry(
  speechProviderCatalog,
  "speech",
);

export const providerCatalogRegistry = new ProviderCatalogRegistry(
  mediaProviderCatalog,
  "media",
);
