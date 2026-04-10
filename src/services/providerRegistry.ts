import providerCatalogJson from '../config/providers.json';
import type {
  GenerationType,
  ModelParameterDefinition,
  ParameterValue,
  ProviderCatalog,
  ProviderDefinition,
  ProviderId,
  ProviderModelDefinition,
} from '../types/imageGeneration';

const providerCatalog = providerCatalogJson as ProviderCatalog;

export const generationProviders = providerCatalog.providers;

export const generationTypeLabels: Record<GenerationType, string> = {
  'text-to-image': 'Text to Image',
  'image-to-image': 'Image to Image',
};

export function getProviderById(providerId: ProviderId): ProviderDefinition | undefined {
  return generationProviders.find((provider) => provider.id === providerId);
}

export function getModelById(
  provider: ProviderDefinition,
  modelId: string,
): ProviderModelDefinition | undefined {
  return provider.models.find((model) => model.id === modelId);
}

export function getVisibleParameters(
  model: ProviderModelDefinition,
  generationType: GenerationType,
): ModelParameterDefinition[] {
  return model.parameters.filter(
    (parameter) =>
      !parameter.appliesTo || parameter.appliesTo.includes(generationType),
  );
}

function getDefaultValue(parameter: ModelParameterDefinition): ParameterValue {
  if (parameter.defaultValue !== undefined) {
    return parameter.defaultValue;
  }

  switch (parameter.type) {
    case 'boolean':
      return false;
    case 'number':
      return 0;
    default:
      return '';
  }
}

export function getDefaultParameterValues(
  model: ProviderModelDefinition,
  generationType: GenerationType,
  existingValues: Record<string, ParameterValue> = {},
): Record<string, ParameterValue> {
  return getVisibleParameters(model, generationType).reduce<Record<string, ParameterValue>>(
    (accumulator, parameter) => {
      accumulator[parameter.key] =
        existingValues[parameter.key] ?? getDefaultValue(parameter);
      return accumulator;
    },
    {},
  );
}

export function isReferenceImageRequired(
  model: ProviderModelDefinition,
  generationType: GenerationType,
): boolean {
  return model.imageInputs.requiredForTypes.includes(generationType);
}

export function getProviderEnvApiKey(provider: ProviderDefinition): string {
  const env = import.meta.env as Record<string, string | undefined>;
  return env[provider.apiKey.envKey]?.trim() ?? '';
}