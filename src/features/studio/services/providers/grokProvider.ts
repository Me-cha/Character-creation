import type {
  GenerateImageResult,
  ImageProviderClient,
  ParameterValue,
  ProviderExecutionRequest,
} from "../../../../types/imageGeneration.ts";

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
): Promise<GrokResponsePayload> {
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
    throw new Error(payload.error?.message || "xAI request failed.");
  }

  return payload as GrokResponsePayload;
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
          })
        : await postJson("/images/generations", request.apiKey, baseBody);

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
