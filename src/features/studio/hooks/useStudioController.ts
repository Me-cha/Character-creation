import { useCallback, useEffect } from "react";
import { useDropzone } from "react-dropzone";
import { useShallow } from "zustand/react/shallow";
import type {
  GenerationArtifact,
  ProviderId,
} from "../../../types/imageGeneration.ts";
import { getErrorMessage } from "../../../shared/errors/getErrorMessage.ts";
import { logUiRuntime } from "../../../shared/logging/clientLogger.ts";
import { useGenerateMediaMutation } from "../api/useGenerateMediaMutation.ts";
import { useActiveGenerationJobs } from "../api/useActiveGenerationJobs.ts";
import { getApiKey } from "../../settings/store/apiKeysStore.ts";
import {
  audioProviderCatalogRegistry,
  imageProviderCatalogRegistry,
  speechProviderCatalogRegistry,
  videoProviderCatalogRegistry,
  type ProviderCatalogRegistry,
} from "../services/providerCatalogRegistry.ts";
import { createReferenceImages } from "../services/referenceImageService.ts";
import {
  useStudioStoreFor,
  type StudioServiceMode,
} from "../store/studioStores.ts";

export type { StudioServiceMode };

function getRegistryForService(
  mode: StudioServiceMode,
): ProviderCatalogRegistry {
  switch (mode) {
    case "video":
      return videoProviderCatalogRegistry;
    case "audio":
      return audioProviderCatalogRegistry;
    case "speech":
      return speechProviderCatalogRegistry;
    default:
      return imageProviderCatalogRegistry;
  }
}

function getExpectedArtifactKind(
  mode: StudioServiceMode,
): "image" | "video" | "audio" {
  switch (mode) {
    case "video":
      return "video";
    case "audio":
    case "speech":
      return "audio";
    default:
      return "image";
  }
}

export function useStudioController(serviceMode: StudioServiceMode) {
  const useStore = useStudioStoreFor(serviceMode);
  const studio = useStore(
    useShallow((state) => ({
      prompt: state.prompt,
      negativePrompt: state.negativePrompt,
      providerId: state.providerId,
      modelId: state.modelId,
      generationType: state.generationType,
      parameterValues: state.parameterValues,
      apiKeys: state.apiKeys,
      referenceImages: state.referenceImages,
      resultArtifact: state.resultArtifact,
      history: state.history,
      error: state.error,
      showByok: state.showByok,
      showHistory: state.showHistory,
      setPrompt: state.setPrompt,
      setNegativePrompt: state.setNegativePrompt,
      selectProvider: state.selectProvider,
      selectModel: state.selectModel,
      selectGenerationType: state.selectGenerationType,
      setParameterValue: state.setParameterValue,
      setApiKey: state.setApiKey,
      clearApiKey: state.clearApiKey,
      addReferenceImages: state.addReferenceImages,
      removeReferenceImage: state.removeReferenceImage,
      clearReferenceImages: state.clearReferenceImages,
      setResultArtifact: state.setResultArtifact,
      addHistoryItem: state.addHistoryItem,
      addHistoryItems: state.addHistoryItems,
      selectHistoryItem: state.selectHistoryItem,
      setError: state.setError,
      clearError: state.clearError,
      setShowByok: state.setShowByok,
      setShowHistory: state.setShowHistory,
      toggleHistory: state.toggleHistory,
    })),
  );
  const registry = getRegistryForService(serviceMode);
  const expectedArtifactKind = getExpectedArtifactKind(serviceMode);
  const providers = registry.listProviders();
  const defaultProvider = registry.getDefaultProvider();

  useEffect(() => {
    const configuredProvider = registry.getProviderById(studio.providerId);
    if (!configuredProvider) {
      studio.selectProvider(defaultProvider.id);
      return;
    }
    const configuredModel = registry.getModelById(
      configuredProvider,
      studio.modelId,
    );
    if (!configuredModel) {
      studio.selectModel(configuredProvider.models[0].id);
      return;
    }
    const normalized = registry.resolveGenerationType(
      configuredModel,
      studio.generationType,
    );
    if (normalized !== studio.generationType) {
      studio.selectGenerationType(normalized);
    }
  }, [
    defaultProvider.id,
    registry,
    studio.generationType,
    studio.modelId,
    studio.providerId,
    studio.selectGenerationType,
    studio.selectModel,
    studio.selectProvider,
  ]);

  const provider =
    registry.getProviderById(studio.providerId) ?? defaultProvider;
  const model =
    registry.getModelById(provider, studio.modelId) ?? provider.models[0];
  const activeGenerationType = registry.resolveGenerationType(
    model,
    studio.generationType,
  );
  const visibleParameters = registry.getVisibleParameters(
    model,
    activeGenerationType,
  );
  const primaryParameters = visibleParameters.filter(
    (p) => p.group !== "additional",
  );
  const additionalParameters = visibleParameters.filter(
    (p) => p.group === "additional",
  );
  const canUploadReferenceImages = model.imageInputs.max > 0;
  const requiresReferenceImage = registry.isReferenceImageRequired(
    model,
    activeGenerationType,
  );
  const generateImageMutation = useGenerateMediaMutation();
  const activeJobsQuery = useActiveGenerationJobs(serviceMode);
  const activeJobs = activeJobsQuery.data ?? [];
  const history = studio.history.filter(
    (item) => item.artifact.kind === expectedArtifactKind,
  );
  const resultArtifact =
    studio.resultArtifact?.kind === expectedArtifactKind
      ? studio.resultArtifact
      : null;

  const reportUiError = (
    event: string,
    message: string,
    details?: unknown,
    level: "warn" | "error" = "error",
  ) => {
    studio.setError(message);
    logUiRuntime(
      event,
      {
        message,
        providerId: provider.id,
        modelId: model.id,
        generationType: activeGenerationType,
        ...((details && typeof details === "object" && !Array.isArray(details)
          ? details
          : details === undefined
            ? {}
            : { details }) as Record<string, unknown>),
      },
      level,
    );
  };

  const handleGenerate = async () => {
    if (!studio.prompt.trim()) {
      reportUiError(
        "ui.generation.validation",
        "Enter a prompt before generating.",
        { validation: "missing-prompt" },
        "warn",
      );
      return;
    }
    if (requiresReferenceImage && studio.referenceImages.length === 0) {
      reportUiError(
        "ui.generation.validation",
        "Upload a reference image.",
        { validation: "missing-reference-image" },
        "warn",
      );
      return;
    }

    studio.clearError();
    studio.setResultArtifact(null);

    try {
      const outcome = await generateImageMutation.mutateAsync({
        providerId: provider.id,
        modelId: model.id,
        generationType: activeGenerationType,
        prompt: studio.prompt.trim(),
        apiKey: getApiKey(provider.id),
        referenceImages: canUploadReferenceImages
          ? studio.referenceImages.map((image) => image.dataUrl)
          : [],
        parameters: studio.parameterValues,
      });

      const primary = outcome.historyItems[0];
      if (!primary)
        throw new Error("Generation completed without a media result.");

      studio.setResultArtifact(primary.artifact);
      if (outcome.historyItems.length === 1) {
        studio.addHistoryItem(primary);
      } else {
        studio.addHistoryItems(outcome.historyItems);
      }
    } catch (error) {
      reportUiError(
        "ui.generation.failed",
        getErrorMessage(error, "Failed to generate media."),
        { error },
      );
    }
  };

  const onDrop = useCallback(
    async (acceptedFiles: File[]) => {
      const availableSlots = Math.max(
        model.imageInputs.max - studio.referenceImages.length,
        0,
      );
      const filesToRead = acceptedFiles.slice(0, availableSlots);
      if (filesToRead.length === 0) return;

      try {
        const nextImages = await createReferenceImages(filesToRead);
        studio.addReferenceImages(nextImages);
        studio.clearError();
      } catch (error) {
        reportUiError(
          "ui.reference-images.failed",
          getErrorMessage(error, "Failed to load image."),
          { error, fileCount: filesToRead.length },
        );
      }
    },
    [
      model.imageInputs.max,
      studio.referenceImages.length,
      studio.addReferenceImages,
      studio.clearError,
      studio.setError,
    ],
  );

  const dropzone = useDropzone({
    onDrop,
    accept: { "image/*": [] },
    disabled: !canUploadReferenceImages,
    multiple: model.imageInputs.max > 1,
    maxFiles: model.imageInputs.max > 0 ? model.imageInputs.max : 1,
  });

  const getDownloadExtension = (artifact: GenerationArtifact): string => {
    const mime = artifact.mimeType?.split(";")[0]?.trim().toLowerCase();
    switch (mime) {
      case "image/jpeg":
        return "jpg";
      case "image/webp":
        return "webp";
      case "image/gif":
        return "gif";
      case "image/avif":
        return "avif";
      case "video/mp4":
        return "mp4";
      case "video/webm":
        return "webm";
      case "video/quicktime":
        return "mov";
      case "audio/mpeg":
      case "audio/mp3":
        return "mp3";
      case "audio/wav":
      case "audio/x-wav":
        return "wav";
      case "audio/flac":
      case "audio/x-flac":
        return "flac";
      case "audio/ogg":
      case "audio/opus":
        return "opus";
      case "audio/aac":
        return "aac";
    }
    try {
      const pathname = new URL(artifact.url).pathname;
      const ext = pathname.split(".").pop()?.toLowerCase();
      if (ext) return ext;
    } catch {
      const ext = artifact.url
        .split(/[?#]/, 1)[0]
        ?.split(".")
        .pop()
        ?.toLowerCase();
      if (ext && ext !== artifact.url.toLowerCase()) return ext;
    }
    if (artifact.kind === "video") return "mp4";
    if (artifact.kind === "audio") return "mp3";
    return "png";
  };

  const downloadArtifact = (artifact: GenerationArtifact, name: string) => {
    const link = document.createElement("a");
    link.href = artifact.url;
    link.download = `${name}.${getDownloadExtension(artifact)}`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return {
    providers,
    provider,
    model,
    activeGenerationType,
    visibleParameters,
    primaryParameters,
    additionalParameters,
    canUploadReferenceImages,
    requiresReferenceImage,
    history,
    resultArtifact,
    isGenerating: generateImageMutation.isPending,
    activeJobs,
    dropzone,
    handleGenerate,
    downloadArtifact,
    ...studio,
  };
}
