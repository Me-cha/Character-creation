import type {
  ImageProviderClient,
  ProviderId,
} from "../../../../types/imageGeneration.ts";
import { StudioConfigurationError } from "../errors/studioErrors.ts";
import { FalProviderClient } from "./falProvider.ts";
import { GeminiProviderClient } from "./geminiProvider.ts";
import { GrokProviderClient } from "./grokProvider.ts";
import { OpenAIProviderClient } from "./openaiProvider.ts";

type ProviderClientCreator = () => ImageProviderClient;

export class ProviderClientFactory {
  private readonly creators = new Map<ProviderId, ProviderClientCreator>();
  private readonly instances = new Map<ProviderId, ImageProviderClient>();

  register(providerId: ProviderId, creator: ProviderClientCreator): this {
    this.creators.set(providerId, creator);
    return this;
  }

  create(providerId: ProviderId): ImageProviderClient {
    const existingClient = this.instances.get(providerId);

    if (existingClient) {
      return existingClient;
    }

    const creator = this.creators.get(providerId);

    if (!creator) {
      throw new StudioConfigurationError(
        `No provider client registered for ${providerId}.`,
      );
    }

    const nextClient = creator();
    this.instances.set(providerId, nextClient);
    return nextClient;
  }
}

export const providerClientFactory = new ProviderClientFactory()
  .register("gemini", () => new GeminiProviderClient())
  .register("fal", () => new FalProviderClient())
  .register("openai", () => new OpenAIProviderClient())
  .register("grok", () => new GrokProviderClient());
