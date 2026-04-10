import { GoogleGenAI } from "@google/genai";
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

function getBooleanParameter(
  parameters: Record<string, ParameterValue>,
  key: string,
): boolean | undefined {
  const value = parameters[key];
  return typeof value === "boolean" ? value : undefined;
}

function toInlineData(imageDataUrl: string) {
  const matches = imageDataUrl.match(
    /^data:([a-zA-Z0-9]+\/[a-zA-Z0-9+.-]+);base64,(.+)$/,
  );

  if (!matches) {
    throw new Error("Unsupported reference image format for Gemini.");
  }

  return {
    inlineData: {
      mimeType: matches[1],
      data: matches[2],
    },
  };
}

export class GeminiProviderClient implements ImageProviderClient {
  async generate(
    request: ProviderExecutionRequest,
  ): Promise<GenerateImageResult> {
    const ai = new GoogleGenAI({ apiKey: request.apiKey });
    const parts: Array<Record<string, unknown>> = [];

    for (const referenceImage of request.referenceImages) {
      parts.push(toInlineData(referenceImage));
    }

    parts.push({ text: request.prompt });

    const config: Record<string, unknown> = {
      responseModalities:
        getStringParameter(request.parameters, "responseMode") ===
        "image-and-text"
          ? ["TEXT", "IMAGE"]
          : ["IMAGE"],
    };

    const aspectRatio = getStringParameter(request.parameters, "aspectRatio");
    const imageSize = getStringParameter(request.parameters, "imageSize");

    if (aspectRatio || imageSize) {
      config.imageConfig = {
        ...(aspectRatio ? { aspectRatio } : {}),
        ...(imageSize ? { imageSize } : {}),
      };
    }

    const thinkingLevel = getStringParameter(
      request.parameters,
      "thinkingLevel",
    );
    const includeThoughts = getBooleanParameter(
      request.parameters,
      "includeThoughts",
    );

    if (thinkingLevel || includeThoughts !== undefined) {
      config.thinkingConfig = {
        ...(thinkingLevel ? { thinkingLevel } : {}),
        ...(includeThoughts !== undefined ? { includeThoughts } : {}),
      };
    }

    if (getBooleanParameter(request.parameters, "webSearchGrounding")) {
      config.tools = [{ googleSearch: {} }];
    }

    const requestLogger = createRequestLogger({
      event: "provider.gemini.generate-content",
      endpoint: `google-genai:${request.model.id}`,
      generationType: request.generationType,
      method: "SDK",
      modelId: request.model.id,
      providerId: request.provider.id,
      request: {
        config,
        contents: { parts },
      },
    });

    let response;

    try {
      response = await ai.models.generateContent({
        model: request.model.id,
        contents: { parts },
        config,
      });
    } catch (error) {
      requestLogger.error(error);
      throw error;
    }

    requestLogger.success({ response });

    const candidate = response.candidates?.[0];
    const responseParts = candidate?.content?.parts ?? [];

    let imageUrl = "";
    let text = "";

    for (const part of responseParts) {
      if (part.thought) {
        continue;
      }

      if (part.inlineData) {
        imageUrl = `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`;
        continue;
      }

      if (part.text) {
        text += part.text;
      }
    }

    if (!imageUrl) {
      throw new Error("Gemini returned no image output.");
    }

    return {
      imageUrl,
      text: text || undefined,
      providerId: request.provider.id,
      modelId: request.model.id,
    };
  }
}
