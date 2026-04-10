import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type {
  GenerationType,
  ParameterValue,
  ProviderId,
} from "../../../types/imageGeneration.ts";
import { providerCatalogRegistry } from "../services/providerCatalogRegistry.ts";
import type {
  HistoryItem,
  ReferenceImage,
  StudioPersistedState,
} from "../types/studio.ts";

const STUDIO_STORAGE_KEY = "ai-persona-studio.session.v2";
const MAX_PERSISTED_INLINE_ASSET_LENGTH = 180_000;

function canPersistAsset(value: string): boolean {
  return (
    !value.startsWith("data:") ||
    value.length <= MAX_PERSISTED_INLINE_ASSET_LENGTH
  );
}

function sanitizeReferenceImages(
  referenceImages: ReferenceImage[],
  maxFiles: number,
): ReferenceImage[] {
  return referenceImages
    .filter((image) => canPersistAsset(image.dataUrl))
    .slice(0, maxFiles);
}

function sanitizeHistory(history: HistoryItem[]): HistoryItem[] {
  return history.filter((item) => canPersistAsset(item.imageUrl)).slice(0, 12);
}

function sanitizeResultImage(imageUrl: string | null): string | null {
  if (!imageUrl) {
    return null;
  }

  return canPersistAsset(imageUrl) ? imageUrl : null;
}

function createStudioPersistedState(
  persistedState?: Partial<StudioPersistedState>,
): StudioPersistedState {
  const defaultProvider = providerCatalogRegistry.getDefaultProvider();
  const provider = persistedState?.providerId
    ? (providerCatalogRegistry.getProviderById(persistedState.providerId) ??
      defaultProvider)
    : defaultProvider;
  const model = persistedState?.modelId
    ? (providerCatalogRegistry.getModelById(provider, persistedState.modelId) ??
      provider.models[0])
    : provider.models[0];
  const generationType = providerCatalogRegistry.resolveGenerationType(
    model,
    persistedState?.generationType ?? model.defaultGenerationType,
  );

  return {
    prompt: persistedState?.prompt ?? "",
    providerId: provider.id,
    modelId: model.id,
    generationType,
    parameterValues: providerCatalogRegistry.getDefaultParameterValues(
      model,
      generationType,
      persistedState?.parameterValues ?? {},
    ),
    apiKeys: persistedState?.apiKeys ?? {},
    referenceImages: sanitizeReferenceImages(
      persistedState?.referenceImages ?? [],
      model.imageInputs.max,
    ),
    resultImage: sanitizeResultImage(persistedState?.resultImage ?? null),
    history: sanitizeHistory(persistedState?.history ?? []),
    showByok: persistedState?.showByok ?? false,
    showHistory: persistedState?.showHistory ?? false,
  };
}

interface StudioStoreState extends StudioPersistedState {
  error: string | null;
}

interface StudioStoreActions {
  setPrompt: (prompt: string) => void;
  selectProvider: (providerId: ProviderId) => void;
  selectModel: (modelId: string) => void;
  selectGenerationType: (generationType: GenerationType) => void;
  setParameterValue: (key: string, value: ParameterValue) => void;
  setApiKey: (providerId: ProviderId, value: string) => void;
  clearApiKey: (providerId: ProviderId) => void;
  addReferenceImages: (referenceImages: ReferenceImage[]) => void;
  removeReferenceImage: (referenceImageId: string) => void;
  clearReferenceImages: () => void;
  setResultImage: (resultImage: string | null) => void;
  addHistoryItem: (historyItem: HistoryItem) => void;
  selectHistoryItem: (imageUrl: string) => void;
  setError: (error: string | null) => void;
  clearError: () => void;
  setShowByok: (showByok: boolean) => void;
  setShowHistory: (showHistory: boolean) => void;
  toggleHistory: () => void;
}

type StudioStore = StudioStoreState & StudioStoreActions;

const initialPersistedState = createStudioPersistedState();

function getCurrentModelLimits(state: StudioStoreState): number {
  const provider =
    providerCatalogRegistry.getProviderById(state.providerId) ??
    providerCatalogRegistry.getDefaultProvider();
  const model =
    providerCatalogRegistry.getModelById(provider, state.modelId) ??
    provider.models[0];

  return model.imageInputs.max;
}

export const useStudioStore = create<StudioStore>()(
  persist(
    (set) => ({
      ...initialPersistedState,
      error: null,
      setPrompt: (prompt) => set({ prompt }),
      selectProvider: (providerId) => {
        const provider = providerCatalogRegistry.getProviderById(providerId);

        if (!provider) {
          return;
        }

        const model = provider.models[0];
        const generationType = model.defaultGenerationType;

        set({
          providerId: provider.id,
          modelId: model.id,
          generationType,
          parameterValues: providerCatalogRegistry.getDefaultParameterValues(
            model,
            generationType,
          ),
          referenceImages: [],
          error: null,
        });
      },
      selectModel: (modelId) =>
        set((state) => {
          const provider =
            providerCatalogRegistry.getProviderById(state.providerId) ??
            providerCatalogRegistry.getDefaultProvider();
          const model = providerCatalogRegistry.getModelById(provider, modelId);

          if (!model) {
            return state;
          }

          const generationType = providerCatalogRegistry.resolveGenerationType(
            model,
            state.generationType,
          );

          return {
            modelId: model.id,
            generationType,
            parameterValues: providerCatalogRegistry.getDefaultParameterValues(
              model,
              generationType,
              state.parameterValues,
            ),
            referenceImages: [],
            error: null,
          };
        }),
      selectGenerationType: (generationType) =>
        set((state) => {
          const provider =
            providerCatalogRegistry.getProviderById(state.providerId) ??
            providerCatalogRegistry.getDefaultProvider();
          const model =
            providerCatalogRegistry.getModelById(provider, state.modelId) ??
            provider.models[0];
          const nextGenerationType =
            providerCatalogRegistry.resolveGenerationType(
              model,
              generationType,
            );

          return {
            generationType: nextGenerationType,
            parameterValues: providerCatalogRegistry.getDefaultParameterValues(
              model,
              nextGenerationType,
              state.parameterValues,
            ),
            referenceImages: [],
            error: null,
          };
        }),
      setParameterValue: (key, value) =>
        set((state) => ({
          parameterValues: {
            ...state.parameterValues,
            [key]: value,
          },
        })),
      setApiKey: (providerId, value) =>
        set((state) => ({
          apiKeys: {
            ...state.apiKeys,
            [providerId]: value,
          },
        })),
      clearApiKey: (providerId) =>
        set((state) => ({
          apiKeys: {
            ...state.apiKeys,
            [providerId]: "",
          },
        })),
      addReferenceImages: (referenceImages) =>
        set((state) => {
          const maxFiles = getCurrentModelLimits(state);
          return {
            referenceImages: [
              ...state.referenceImages,
              ...referenceImages,
            ].slice(0, maxFiles),
          };
        }),
      removeReferenceImage: (referenceImageId) =>
        set((state) => ({
          referenceImages: state.referenceImages.filter(
            (referenceImage) => referenceImage.id !== referenceImageId,
          ),
        })),
      clearReferenceImages: () => set({ referenceImages: [] }),
      setResultImage: (resultImage) => set({ resultImage }),
      addHistoryItem: (historyItem) =>
        set((state) => ({
          history: [historyItem, ...state.history].slice(0, 12),
        })),
      selectHistoryItem: (imageUrl) => set({ resultImage: imageUrl }),
      setError: (error) => set({ error }),
      clearError: () => set({ error: null }),
      setShowByok: (showByok) => set({ showByok }),
      setShowHistory: (showHistory) => set({ showHistory }),
      toggleHistory: () =>
        set((state) => ({
          showHistory: !state.showHistory,
        })),
    }),
    {
      name: STUDIO_STORAGE_KEY,
      storage: createJSONStorage(() => sessionStorage),
      partialize: (state) =>
        createStudioPersistedState({
          prompt: state.prompt,
          providerId: state.providerId,
          modelId: state.modelId,
          generationType: state.generationType,
          parameterValues: state.parameterValues,
          apiKeys: state.apiKeys,
          referenceImages: state.referenceImages,
          resultImage: state.resultImage,
          history: state.history,
          showByok: state.showByok,
          showHistory: state.showHistory,
        }),
      merge: (persistedState, currentState) => ({
        ...currentState,
        ...createStudioPersistedState(
          (persistedState as Partial<StudioPersistedState>) ?? undefined,
        ),
      }),
    },
  ),
);
