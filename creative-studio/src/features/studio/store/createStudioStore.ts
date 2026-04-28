/**
 * Factory that builds a Zustand studio store bound to a specific provider
 * catalog registry (image OR video). Each service gets its own sessionStorage
 * key so Image and Video tabs don't share provider/model/prompt state.
 */
import { create, type StoreApi, type UseBoundStore } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type {
  GenerationArtifact,
  GenerationType,
  ParameterValue,
  ProviderId,
} from "../../../types/imageGeneration.ts";
import type { ProviderCatalogRegistry } from "../services/providerCatalogRegistry.ts";
import type {
  HistoryItem,
  ReferenceImage,
  StudioPersistedState,
} from "../types/studio.ts";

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
    .filter((i) => canPersistAsset(i.dataUrl))
    .slice(0, maxFiles);
}

function sanitizeArtifact(
  a: GenerationArtifact | null | undefined,
): GenerationArtifact | null {
  if (!a || !canPersistAsset(a.url)) return null;
  const thumb =
    a.thumbnailUrl && canPersistAsset(a.thumbnailUrl)
      ? a.thumbnailUrl
      : undefined;
  return { ...a, ...(thumb ? { thumbnailUrl: thumb } : {}) };
}

function sanitizeHistory(history: HistoryItem[]): HistoryItem[] {
  return history
    .map((item) => {
      const artifact = sanitizeArtifact(item.artifact);
      return artifact ? { ...item, artifact } : null;
    })
    .filter((i): i is HistoryItem => Boolean(i))
    .slice(0, 24);
}

function buildPersistedSnapshot(
  state: StudioStoreState,
): StudioPersistedState {
  return {
    prompt: state.prompt,
    negativePrompt: state.negativePrompt,
    providerId: state.providerId,
    modelId: state.modelId,
    generationType: state.generationType,
    parameterValues: state.parameterValues,
    apiKeys: state.apiKeys,
    // Uploaded files should stay in-memory only; persisting data URLs quickly
    // exhausts sessionStorage quota, especially in the video studio.
    referenceImages: [],
    resultArtifact: sanitizeArtifact(state.resultArtifact),
    history: sanitizeHistory(state.history),
    showByok: state.showByok,
    showHistory: state.showHistory,
  };
}

export interface StudioStoreState extends StudioPersistedState {
  error: string | null;
  negativePrompt: string;
}

export interface StudioStoreActions {
  setPrompt: (prompt: string) => void;
  setNegativePrompt: (prompt: string) => void;
  selectProvider: (providerId: ProviderId | string) => void;
  selectModel: (modelId: string) => void;
  selectGenerationType: (generationType: GenerationType) => void;
  setParameterValue: (key: string, value: ParameterValue) => void;
  setApiKey: (providerId: ProviderId | string, value: string) => void;
  clearApiKey: (providerId: ProviderId | string) => void;
  addReferenceImages: (referenceImages: ReferenceImage[]) => void;
  removeReferenceImage: (referenceImageId: string) => void;
  clearReferenceImages: () => void;
  setResultArtifact: (resultArtifact: GenerationArtifact | null) => void;
  addHistoryItem: (historyItem: HistoryItem) => void;
  addHistoryItems: (historyItems: HistoryItem[]) => void;
  selectHistoryItem: (artifact: GenerationArtifact) => void;
  setError: (error: string | null) => void;
  clearError: () => void;
  setShowByok: (showByok: boolean) => void;
  setShowHistory: (showHistory: boolean) => void;
  toggleHistory: () => void;
}

export type StudioStore = StudioStoreState & StudioStoreActions;

interface StudioStoreFactoryOptions {
  storageKey: string;
  registry: ProviderCatalogRegistry;
}

function buildInitial(
  registry: ProviderCatalogRegistry,
  persistedState?: Partial<StudioPersistedState & { negativePrompt?: string }>,
): StudioStoreState {
  const defaultProvider = registry.getDefaultProvider();
  const provider = persistedState?.providerId
    ? (registry.getProviderById(persistedState.providerId) ?? defaultProvider)
    : defaultProvider;
  const model = persistedState?.modelId
    ? (registry.getModelById(provider, persistedState.modelId) ??
      provider.models[0])
    : provider.models[0];
  const generationType = registry.resolveGenerationType(
    model,
    persistedState?.generationType ?? model.defaultGenerationType,
  );

  return {
    prompt: persistedState?.prompt ?? "",
    negativePrompt: persistedState?.negativePrompt ?? "",
    providerId: provider.id,
    modelId: model.id,
    generationType,
    parameterValues: registry.getDefaultParameterValues(
      model,
      generationType,
      persistedState?.parameterValues ?? {},
    ),
    apiKeys: persistedState?.apiKeys ?? {},
    referenceImages: sanitizeReferenceImages(
      persistedState?.referenceImages ?? [],
      model.imageInputs.max,
    ),
    resultArtifact: sanitizeArtifact(persistedState?.resultArtifact ?? null),
    history: sanitizeHistory(persistedState?.history ?? []),
    showByok: persistedState?.showByok ?? false,
    showHistory: persistedState?.showHistory ?? false,
    error: null,
  };
}

export function createStudioStore({
  storageKey,
  registry,
}: StudioStoreFactoryOptions): UseBoundStore<StoreApi<StudioStore>> {
  const getLimit = (state: StudioStoreState) => {
    const provider =
      registry.getProviderById(state.providerId) ??
      registry.getDefaultProvider();
    const model =
      registry.getModelById(provider, state.modelId) ?? provider.models[0];
    return model.imageInputs.max;
  };

  return create<StudioStore>()(
    persist(
      (set) => ({
        ...buildInitial(registry),
        setPrompt: (prompt) => set({ prompt }),
        setNegativePrompt: (negativePrompt) => set({ negativePrompt }),
        selectProvider: (providerId) => {
          const provider = registry.getProviderById(providerId as ProviderId);
          if (!provider) return;
          const model = provider.models[0];
          const generationType = model.defaultGenerationType;
          set({
            providerId: provider.id,
            modelId: model.id,
            generationType,
            parameterValues: registry.getDefaultParameterValues(
              model,
              generationType,
            ),
            referenceImages: [],
            resultArtifact: null,
            error: null,
          });
        },
        selectModel: (modelId) =>
          set((state) => {
            const provider =
              registry.getProviderById(state.providerId) ??
              registry.getDefaultProvider();
            const model = registry.getModelById(provider, modelId);
            if (!model) return state;
            const generationType = registry.resolveGenerationType(
              model,
              state.generationType,
            );
            return {
              modelId: model.id,
              generationType,
              parameterValues: registry.getDefaultParameterValues(
                model,
                generationType,
                state.parameterValues,
              ),
              referenceImages: [],
              resultArtifact: null,
              error: null,
            };
          }),
        selectGenerationType: (generationType) =>
          set((state) => {
            const provider =
              registry.getProviderById(state.providerId) ??
              registry.getDefaultProvider();
            const model =
              registry.getModelById(provider, state.modelId) ??
              provider.models[0];
            const next = registry.resolveGenerationType(model, generationType);
            return {
              generationType: next,
              parameterValues: registry.getDefaultParameterValues(
                model,
                next,
                state.parameterValues,
              ),
              referenceImages: [],
              resultArtifact: null,
              error: null,
            };
          }),
        setParameterValue: (key, value) =>
          set((state) => ({
            parameterValues: { ...state.parameterValues, [key]: value },
          })),
        setApiKey: (providerId, value) =>
          set((state) => ({
            apiKeys: { ...state.apiKeys, [providerId]: value },
          })),
        clearApiKey: (providerId) =>
          set((state) => ({ apiKeys: { ...state.apiKeys, [providerId]: "" } })),
        addReferenceImages: (refs) =>
          set((state) => ({
            referenceImages: [...state.referenceImages, ...refs].slice(
              0,
              getLimit(state),
            ),
          })),
        removeReferenceImage: (id) =>
          set((state) => ({
            referenceImages: state.referenceImages.filter((r) => r.id !== id),
          })),
        clearReferenceImages: () => set({ referenceImages: [] }),
        setResultArtifact: (resultArtifact) => set({ resultArtifact }),
        addHistoryItem: (item) =>
          set((state) => ({ history: [item, ...state.history].slice(0, 24) })),
        addHistoryItems: (items) =>
          set((state) => ({
            history: [...items, ...state.history].slice(0, 24),
          })),
        selectHistoryItem: (artifact) => set({ resultArtifact: artifact }),
        setError: (error) => set({ error }),
        clearError: () => set({ error: null }),
        setShowByok: (showByok) => set({ showByok }),
        setShowHistory: (showHistory) => set({ showHistory }),
        toggleHistory: () => set((s) => ({ showHistory: !s.showHistory })),
      }),
      {
        name: storageKey,
        storage: createJSONStorage(() => sessionStorage),
        partialize: (s) => buildPersistedSnapshot(s),
        merge: (persisted, current) => ({
          ...current,
          ...buildInitial(
            registry,
            (persisted as Partial<StudioPersistedState>) ?? undefined,
          ),
        }),
      },
    ),
  );
}
