import type {
  GenerateImageResult,
  ImageProviderClient,
  ParameterValue,
  ProviderExecutionRequest,
} from "../../../../types/imageGeneration.ts";
import { createRequestLogger } from "../../../../shared/logging/clientLogger.ts";

interface GrokResponsePayload {
  data?: Array<{
    b64_json?: string;
    revised_prompt?: string;
    url?: string;
  }>;
}

function getStringParameter(
  parameters: Record<string, ParameterValue>,
  key: string,
): string | undefined {
  const value = parameters[key];
  return typeof value === "string" && value.trim() ? value : undefined;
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
): Promise<GrokResponsePayload> {
  const requestLogger = createRequestLogger({
    event: "provider.grok.request",
    endpoint: `https://api.x.ai/v1${endpoint}`,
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
    const response = await fetch(`https://api.x.ai/v1${endpoint}`, {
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
      throw new Error(payload.error?.message || "xAI request failed.");
    }

    requestLogger.success({
      response: payload,
      status: response.status,
      statusText: response.statusText,
    });

    return payload as GrokResponsePayload;
  } catch (error) {
    if (!hasLoggedError) {
      requestLogger.error(error);
    }

    throw error;
  }
}

export class GrokProviderClient implements ImageProviderClient {
  async generate(
    request: ProviderExecutionRequest,
  ): Promise<GenerateImageResult> {
    const aspectRatio = getStringParameter(request.parameters, "aspectRatio");
    const resolution = getStringParameter(request.parameters, "resolution");

    const baseBody: Record<string, unknown> = {
      model: request.model.id,
      prompt: request.prompt,
      response_format: "b64_json",
      ...(aspectRatio ? { aspect_ratio: aspectRatio } : {}),
      ...(resolution ? { resolution } : {}),
    };

    const payload =
      request.generationType === "image-to-image"
        ? await postJson("/images/edits", request.apiKey, {
            ...baseBody,
            image: {
              url: request.referenceImages[0],
              type: "image_url",
            },
          }, {
            generationType: request.generationType,
            modelId: request.model.id,
            providerId: request.provider.id,
          })
        : await postJson("/images/generations", request.apiKey, baseBody, {
            generationType: request.generationType,
            modelId: request.model.id,
            providerId: request.provider.id,
          });

    const firstImage = payload.data?.[0];

    if (!firstImage) {
      throw new Error("xAI returned no image data.");
    }

    const imageUrl = firstImage.b64_json
      ? `data:image/jpeg;base64,${firstImage.b64_json}`
      : firstImage.url;

    if (!imageUrl) {
      throw new Error("xAI returned no image payload.");
    }

    return {
      imageUrl,
      revisedPrompt: firstImage.revised_prompt,
      providerId: request.provider.id,
      modelId: request.model.id,
    };
  }
}
