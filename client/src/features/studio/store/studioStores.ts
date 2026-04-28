import {
  audioProviderCatalogRegistry,
  imageProviderCatalogRegistry,
  speechProviderCatalogRegistry,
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

export const useAudioStudioStore = createStudioStore({
  storageKey: "ai-persona-studio.audio.v1",
  registry: audioProviderCatalogRegistry,
});

export const useSpeechStudioStore = createStudioStore({
  storageKey: "ai-persona-studio.speech.v1",
  registry: speechProviderCatalogRegistry,
});

export type StudioServiceMode = "image" | "video" | "audio" | "speech";

export function useStudioStoreFor(mode: StudioServiceMode) {
  switch (mode) {
    case "video":
      return useVideoStudioStore;
    case "audio":
      return useAudioStudioStore;
    case "speech":
      return useSpeechStudioStore;
    default:
      return useImageStudioStore;
  }
}
