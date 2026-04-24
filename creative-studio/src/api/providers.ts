import type { ProviderCatalog } from "../types/imageGeneration.ts";
import type { LlmProviderCatalog } from "../types/llmProvider.ts";
import { api } from "./client.ts";

export function fetchProviderCatalog(
  domain: "image" | "video" | "llm" | "media",
  signal?: AbortSignal,
): Promise<ProviderCatalog | LlmProviderCatalog> {
  return api.get<ProviderCatalog | LlmProviderCatalog>(
    `/providers/${domain}`,
    signal,
  );
}
