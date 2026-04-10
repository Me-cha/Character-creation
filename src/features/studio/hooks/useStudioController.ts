import { useCallback } from "react";
import { useDropzone } from "react-dropzone";
import { useShallow } from "zustand/react/shallow";
import { getErrorMessage } from "../../../shared/errors/getErrorMessage.ts";
import { logUiRuntime } from "../../../shared/logging/clientLogger.ts";
import { useGenerateImageMutation } from "../api/useGenerateImageMutation.ts";
import { providerCatalogRegistry } from "../services/providerCatalogRegistry.ts";
import { createReferenceImages } from "../services/referenceImageService.ts";
import { useStudioStore } from "../store/studioStore.ts";
import type { ApiKeySource } from "../types/studio.ts";

export function useStudioController() {
  const studio = useStudioStore(
    useShallow((state) => ({
      prompt: state.prompt,
      providerId: state.providerId,
      modelId: state.modelId,
      generationType: state.generationType,
      parameterValues: state.parameterValues,
      apiKeys: state.apiKeys,
      referenceImages: state.referenceImages,
      resultImage: state.resultImage,
      history: state.history,
      error: state.error,
      showByok: state.showByok,
      showHistory: state.showHistory,
      setPrompt: state.setPrompt,
      selectProvider: state.selectProvider,
      selectModel: state.selectModel,
      selectGenerationType: state.selectGenerationType,
      setParameterValue: state.setParameterValue,
      setApiKey: state.setApiKey,
      clearApiKey: state.clearApiKey,
      addReferenceImages: state.addReferenceImages,
      removeReferenceImage: state.removeReferenceImage,
      clearReferenceImages: state.clearReferenceImages,
      setResultImage: state.setResultImage,
      addHistoryItem: state.addHistoryItem,
      selectHistoryItem: state.selectHistoryItem,
      setError: state.setError,
      clearError: state.clearError,
      setShowByok: state.setShowByok,
      setShowHistory: state.setShowHistory,
      toggleHistory: state.toggleHistory,
    })),
  );

  const provider =
    providerCatalogRegistry.getProviderById(studio.providerId) ??
    providerCatalogRegistry.getDefaultProvider();
  const model =
    providerCatalogRegistry.getModelById(provider, studio.modelId) ??
    provider.models[0];
  const activeGenerationType = providerCatalogRegistry.resolveGenerationType(
    model,
    studio.generationType,
  );
  const visibleParameters = providerCatalogRegistry.getVisibleParameters(
    model,
    activeGenerationType,
  );
  const primaryParameters = visibleParameters.filter(
    (parameter) => parameter.group !== "additional",
  );
  const additionalParameters = visibleParameters.filter(
    (parameter) => parameter.group === "additional",
  );
  const envApiKey = providerCatalogRegistry.getProviderEnvApiKey(provider);
  const browserApiKey = studio.apiKeys[provider.id]?.trim() ?? "";
  const resolvedApiKey = browserApiKey || envApiKey;
  const apiKeySource: ApiKeySource = browserApiKey
    ? "browser"
    : envApiKey
      ? "env"
      : "missing";
  const canUploadReferenceImages =
    activeGenerationType === "image-to-image" && model.imageInputs.max > 0;
  const requiresReferenceImage =
    providerCatalogRegistry.isReferenceImageRequired(
      model,
      activeGenerationType,
    );
  const generateImageMutation = useGenerateImageMutation();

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

    if (!resolvedApiKey.trim()) {
      reportUiError(
        "ui.generation.validation",
        `Add a ${provider.label} API key.`,
        { validation: "missing-api-key" },
        "warn",
      );
      return;
    }

    studio.clearError();
    studio.setResultImage(null);

    try {
      const outcome = await generateImageMutation.mutateAsync({
        providerId: provider.id,
        modelId: model.id,
        generationType: activeGenerationType,
        prompt: studio.prompt.trim(),
        apiKey: resolvedApiKey.trim(),
        referenceImages: canUploadReferenceImages
          ? studio.referenceImages.map((image) => image.dataUrl)
          : [],
        parameters: studio.parameterValues,
      });

      studio.setResultImage(outcome.historyItem.imageUrl);
      studio.addHistoryItem(outcome.historyItem);
    } catch (error) {
      reportUiError(
        "ui.generation.failed",
        getErrorMessage(error, "Failed to generate image."),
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

      if (filesToRead.length === 0) {
        return;
      }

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

  const downloadImage = (url: string, name: string) => {
    const link = document.createElement("a");
    link.href = url;
    link.download = `${name}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return {
    provider,
    model,
    activeGenerationType,
    visibleParameters,
    primaryParameters,
    additionalParameters,
    resolvedApiKey,
    apiKeySource,
    canUploadReferenceImages,
    requiresReferenceImage,
    isGenerating: generateImageMutation.isPending,
    dropzone,
    handleGenerate,
    downloadImage,
    ...studio,
  };
}
