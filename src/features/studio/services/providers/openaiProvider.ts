import type {
  GenerateImageResult,
  ImageProviderClient,
  ParameterValue,
  ProviderExecutionRequest,
} from "../../../../types/imageGeneration.ts";
import { createRequestLogger } from "../../../../shared/logging/clientLogger.ts";

interface OpenAIImagePayload {
  background?: string;
  data?: Array<{
    b64_json?: string;
    revised_prompt?: string;
    url?: string;
  }>;
  output_format?: string;
}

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

function getMimeType(outputFormat: string | undefined): string {
  switch (outputFormat) {
    case "jpeg":
      return "image/jpeg";
    case "webp":
      return "image/webp";
    default:
      return "image/png";
  }
}

async function postJson(
  endpoint: string,
  apiKey: string,
  body: Record<string, unknown>,
  context: {
    generationType: ProviderExecutionRequest["generationType"];
    modelId: string;
    providerId: ProviderExecutionRequest["provider"]["id"];
  },
): Promise<OpenAIImagePayload> {
  const requestLogger = createRequestLogger({
    event: "provider.openai.request",
    endpoint: `https://api.openai.com/v1${endpoint}`,
    generationType: context.generationType,
    method: "POST",
    modelId: context.modelId,
    providerId: context.providerId,
    request: {
      body,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
    },
  });
  let hasLoggedError = false;

  try {
    const response = await fetch(`https://api.openai.com/v1${endpoint}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });

    const payload = await response.json();

    if (!response.ok) {
      hasLoggedError = true;
      requestLogger.error(payload, {
        response: payload,
        status: response.status,
        statusText: response.statusText,
      });
      throw new Error(payload.error?.message || "OpenAI request failed.");
    }

    requestLogger.success({
      response: payload,
      status: response.status,
      statusText: response.statusText,
    });

    return payload as OpenAIImagePayload;
  } catch (error) {
    if (!hasLoggedError) {
      requestLogger.error(error);
    }

    throw error;
  }
}

export class OpenAIProviderClient implements ImageProviderClient {
  async generate(
    request: ProviderExecutionRequest,
  ): Promise<GenerateImageResult> {
    const outputFormat =
      getStringParameter(request.parameters, "outputFormat") ?? "png";
    const compression = getNumberParameter(
      request.parameters,
      "outputCompression",
    );

    const baseBody: Record<string, unknown> = {
      model: request.model.id,
      prompt: request.prompt,
      size: getStringParameter(request.parameters, "size"),
      quality: getStringParameter(request.parameters, "quality"),
      background: getStringParameter(request.parameters, "background"),
      moderation: getStringParameter(request.parameters, "moderation"),
      output_format: outputFormat,
    };

    if (outputFormat !== "png" && compression !== undefined) {
      baseBody.output_compression = compression;
    }

    let payload: OpenAIImagePayload;

    if (request.generationType === "image-to-image") {
      payload = await postJson("/images/edits", request.apiKey, {
        ...baseBody,
        images: request.referenceImages.map((imageUrl) => ({
          image_url: imageUrl,
        })),
        input_fidelity: getStringParameter(request.parameters, "inputFidelity"),
      }, {
        generationType: request.generationType,
        modelId: request.model.id,
        providerId: request.provider.id,
      });
    } else {
      payload = await postJson(
        "/images/generations",
        request.apiKey,
        baseBody,
        {
          generationType: request.generationType,
          modelId: request.model.id,
          providerId: request.provider.id,
        },
      );
    }

    const firstImage = payload.data?.[0];

    if (!firstImage) {
      throw new Error("OpenAI returned no image data.");
    }

    const imageUrl = firstImage.b64_json
      ? `data:${getMimeType(payload.output_format || outputFormat)};base64,${firstImage.b64_json}`
      : firstImage.url;

    if (!imageUrl) {
      throw new Error("OpenAI returned no image payload.");
    }

    return {
      imageUrl,
      revisedPrompt: firstImage.revised_prompt,
      providerId: request.provider.id,
      modelId: request.model.id,
    };
  }
}
