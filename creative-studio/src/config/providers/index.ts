import audioProvidersJson from "./audioProviders.json";
import imageProvidersJson from "./imageProviders.json";
import llmProvidersJson from "./llmProviders.json";
import speechProvidersJson from "./speechProviders.json";
import videoProvidersJson from "./videoProviders.json";
import type {
  ProviderCatalog,
  ProviderDefinition,
  ProviderId,
} from "../../types/imageGeneration.ts";
import type { LlmProviderCatalog } from "../../types/llmProvider.ts";

function mergeProviderCatalogs(
  ...catalogs: ProviderCatalog[]
): ProviderCatalog {
  const providers = new Map<ProviderId, ProviderDefinition>();

  for (const catalog of catalogs) {
    for (const provider of catalog.providers) {
      const existingProvider = providers.get(provider.id);

      if (!existingProvider) {
        providers.set(provider.id, {
          ...provider,
          models: [...provider.models],
        });
        continue;
      }

      const knownModelIds = new Set(
        existingProvider.models.map((model) => model.id),
      );

      for (const model of provider.models) {
        if (!knownModelIds.has(model.id)) {
          existingProvider.models.push(model);
          knownModelIds.add(model.id);
        }
      }
    }
  }

  return {
    providers: [...providers.values()],
  };
}

export const imageProviderCatalog = imageProvidersJson as ProviderCatalog;
export const videoProviderCatalog = videoProvidersJson as ProviderCatalog;
export const audioProviderCatalog = audioProvidersJson as ProviderCatalog;
export const speechProviderCatalog = speechProvidersJson as ProviderCatalog;
export const mediaProviderCatalog = mergeProviderCatalogs(
  imageProviderCatalog,
  videoProviderCatalog,
  audioProviderCatalog,
  speechProviderCatalog,
);
export const llmProviderCatalog = llmProvidersJson as LlmProviderCatalog;
