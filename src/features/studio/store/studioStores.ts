import {
  imageProviderCatalogRegistry,
  videoProviderCatalogRegistry,
} from "../services/providerCatalogRegistry.ts";
import { createStudioStore } from "./createStudioStore.ts";

export const useImageStudioStore = createStudioStore({
  storageKey: "ai-persona-studio.image.v1",
  registry: imageProviderCatalogRegistry,
});

export const useVideoStudioStore = createStudioStore({
  storageKey: "ai-persona-studio.video.v1",
  registry: videoProviderCatalogRegistry,
});

export type StudioServiceMode = "image" | "video";

export function useStudioStoreFor(mode: StudioServiceMode) {
  return mode === "video" ? useVideoStudioStore : useImageStudioStore;
}
