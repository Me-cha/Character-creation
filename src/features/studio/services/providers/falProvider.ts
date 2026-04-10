import { fal } from "@fal-ai/client";
import { getErrorMessage } from "../../../../shared/errors/getErrorMessage.ts";
import { createRequestLogger } from "../../../../shared/logging/clientLogger.ts";
import type {
  GenerateImageResult,
  ImageProviderClient,
  ParameterValue,
  ProviderExecutionRequest,
} from "../../../../types/imageGeneration.ts";

function getStringParameter(
  parameters: Record<string, ParameterValue>,
  key: string,
): string | undefined {
  const value = parameters[key];
  return typeof value === "string" && value.trim() ? value : undefined;
}

function getNumberParameter(
  parameters: Record<string, ParameterValue>,
  key: string,
): number | undefined {
  const value = parameters[key];

  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === "string" && value.trim()) {
    const parsedValue = Number(value);
    return Number.isFinite(parsedValue) ? parsedValue : undefined;
  }

  return undefined;
}

function getBooleanParameter(
  parameters: Record<string, ParameterValue>,
  key: string,
): boolean | undefined {
  const value = parameters[key];
  return typeof value === "boolean" ? value : undefined;
}

function getListParameter(
  parameters: Record<string, ParameterValue>,
  key: string,
): string[] | undefined {
  const value = getStringParameter(parameters, key);

  if (!value) {
    return undefined;
  }

  const items = value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

  return items.length > 0 ? items : undefined;
}

type FalLora = {
  path: string;
  scale?: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function getLoraPath(value: unknown): string | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  if (typeof value.path === "string" && value.path.trim()) {
    return value.path.trim();
  }

  if (typeof value.url === "string" && value.url.trim()) {
    return value.url.trim();
  }

  return undefined;
}

function getLoraScale(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === "string" && value.trim()) {
    const parsedValue = Number(value);
    return Number.isFinite(parsedValue) ? parsedValue : undefined;
  }

  return undefined;
}

function parseFalLoras(
  parameters: Record<string, ParameterValue>,
): FalLora[] | undefined {
  const rawValue = getStringParameter(parameters, "loras");

  if (rawValue) {
    let parsedValue: unknown;

    try {
      parsedValue = JSON.parse(rawValue);
    } catch {
      throw new Error(
        'LoRAs must be valid JSON. Example: [{"path":"https://.../lora.safetensors","scale":1}]',
      );
    }

    if (!Array.isArray(parsedValue)) {
      throw new Error(
        'LoRAs must be a JSON array. Example: [{"path":"https://.../lora.safetensors","scale":1}]',
      );
    }

    const loras = parsedValue.map((entry, index) => {
      if (typeof entry === "string" && entry.trim()) {
        return { path: entry.trim() };
      }

      const path = getLoraPath(entry);

      if (!path) {
        throw new Error(
          `LoRA entry ${index + 1} must include a valid "path" value.`,
        );
      }

      const scale = isRecord(entry) ? getLoraScale(entry.scale) : undefined;

      if (isRecord(entry) && entry.scale !== undefined && scale === undefined) {
        throw new Error(
          `LoRA entry ${index + 1} has an invalid "scale" value.`,
        );
      }

      return scale === undefined ? { path } : { path, scale };
    });

    return loras.length > 0 ? loras : undefined;
  }

  const legacyUrls = getListParameter(parameters, "loraUrls");
  const legacyScale = getNumberParameter(parameters, "loraScale") ?? 1;

  if (!legacyUrls) {
    return undefined;
  }

  return legacyUrls.map((path) => ({
    path,
    scale: legacyScale,
  }));
}

export class FalProviderClient implements ImageProviderClient {
  async generate(
    request: ProviderExecutionRequest,
  ): Promise<GenerateImageResult> {
    try {
      fal.config({
        credentials: request.apiKey,
      });

      const loras = parseFalLoras(request.parameters);
      const imageUrl = request.referenceImages[0];
      const syncMode =
        getBooleanParameter(request.parameters, "syncMode") ?? true;
      const input: Record<string, unknown> = {
        prompt: request.prompt,
        output_format: getStringParameter(request.parameters, "outputFormat"),
        acceleration: getStringParameter(request.parameters, "acceleration"),
        num_inference_steps: getNumberParameter(
          request.parameters,
          "numInferenceSteps",
        ),
        guidance_scale: getNumberParameter(request.parameters, "guidanceScale"),
        enable_safety_checker: getBooleanParameter(
          request.parameters,
          "enableSafetyChecker",
        ),
        seed: getNumberParameter(request.parameters, "seed"),
        sync_mode: syncMode,
        num_images: 1,
      };

      const imageSize = getStringParameter(request.parameters, "imageSize");
      const resolutionMode = getStringParameter(
        request.parameters,
        "resolutionMode",
      );

      if (imageSize) {
        input.image_size = imageSize;
      }

      if (resolutionMode) {
        input.resolution_mode = resolutionMode;
      }

      if (loras) {
        input.loras = loras;
      }

      if (request.generationType === "image-to-image") {
        if (!imageUrl) {
          throw new Error("fal image-to-image requires a reference image.");
        }

        input.image_url = imageUrl;

        const strength = getNumberParameter(request.parameters, "strength");

        if (strength !== undefined) {
          input.strength = strength;
        }
      }

      const requestLogger = createRequestLogger({
        event: "provider.fal.subscribe",
        endpoint: request.model.id,
        generationType: request.generationType,
        method: "SDK",
        modelId: request.model.id,
        providerId: request.provider.id,
        request: {
          input,
        },
      });

      let result;

      try {
        result = await fal.subscribe(request.model.id, {
          input,
        });
      } catch (error) {
        requestLogger.error(error);
        throw error;
      }

      requestLogger.success({ result });

      const resultImageUrl = result.data?.images?.[0]?.url;

      if (!resultImageUrl) {
        throw new Error(
          syncMode
            ? "fal returned no image payload."
            : "Sync Mode is disabled, so fal did not return an inline image payload. Enable Sync Mode to display the generated image in the app.",
        );
      }

      return {
        imageUrl: resultImageUrl,
        providerId: request.provider.id,
        modelId: request.model.id,
      };
    } catch (error) {
      throw new Error(getErrorMessage(error, "fal request failed."));
    }
  }
}
