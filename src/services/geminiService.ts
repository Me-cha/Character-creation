import { GoogleGenAI } from "@google/genai";


export interface ImageGenerationOptions {
  prompt: string;
  referenceImage?: string; // base64
  aspectRatio?: "1:1" | "3:4" | "4:3" | "9:16" | "16:9" | "1:4" | "1:8" | "4:1" | "8:1";
  imageSize?: "512px" | "1K" | "2K" | "4K";
}

export async function generateImage(options: ImageGenerationOptions) {
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const { prompt, referenceImage, aspectRatio = "1:1", imageSize = "1K" } = options;

  const parts: any[] = [{ text: prompt }];

  if (referenceImage) {
    // Extract mime type and data from base64 string
    const matches = referenceImage.match(/^data:([a-zA-Z0-9]+\/[a-zA-Z0-9-.+]+);base64,(.+)$/);
    if (matches && matches.length === 3) {
      parts.unshift({
        inlineData: {
          mimeType: matches[1],
          data: matches[2],
        },
      });
    }
  }

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3.1-flash-image-preview",
      contents: { parts },
      config: {
        imageConfig: {
          aspectRatio,
          imageSize,
        },
        tools: [
          {
            googleSearch: {
              searchTypes: {
                webSearch: {},
                imageSearch: {},
              },
            },
          },
        ],
      },
    });

    const candidate = response.candidates?.[0];
    if (!candidate || !candidate.content || !candidate.content.parts) {
      throw new Error("No image generated in response.");
    }

    let generatedImageUrl = "";
    let generatedText = "";

    for (const part of candidate.content.parts) {
      if (part.inlineData) {
        generatedImageUrl = `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`;
      } else if (part.text) {
        generatedText += part.text;
      }
    }

    if (!generatedImageUrl) {
      throw new Error("No image found in the response parts.");
    }

    return {
      imageUrl: generatedImageUrl,
      text: generatedText,
    };
  } catch (error) {
    console.error("Error generating image:", error);
    throw error;
  }
}
