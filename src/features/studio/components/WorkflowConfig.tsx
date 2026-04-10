import { Key, Sliders } from "lucide-react";
import type {
  GenerationType,
  ProviderDefinition,
  ProviderId,
  ProviderModelDefinition,
} from "../../../types/imageGeneration.ts";
import {
  generationTypeLabels,
  providerCatalogRegistry,
} from "../services/providerCatalogRegistry.ts";
import type { ApiKeySource } from "../types/studio.ts";

interface WorkflowConfigProps {
  provider: ProviderDefinition;
  model: ProviderModelDefinition;
  activeGenerationType: GenerationType;
  showByok: boolean;
  resolvedApiKey: string;
  apiKeySource: ApiKeySource;
  apiKeys: Partial<Record<ProviderId, string>>;
  onProviderChange: (providerId: ProviderId) => void;
  onModelChange: (modelId: string) => void;
  onGenerationTypeChange: (generationType: GenerationType) => void;
  onApiKeyChange: (providerId: ProviderId, value: string) => void;
  onClearApiKey: (providerId: ProviderId) => void;
  onToggleByok: () => void;
}

export function WorkflowConfig({
  provider,
  model,
  activeGenerationType,
  showByok,
  resolvedApiKey,
  apiKeySource,
  apiKeys,
  onProviderChange,
  onModelChange,
  onGenerationTypeChange,
  onApiKeyChange,
  onClearApiKey,
  onToggleByok,
}: WorkflowConfigProps) {
  const providers = providerCatalogRegistry.listProviders();

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="flex h-6 w-6 items-center justify-center rounded bg-blue-500/10">
            <Sliders className="h-3.5 w-3.5 text-blue-400" />
          </div>
          <h2 className="text-[13px] font-bold uppercase tracking-widest text-neutral-300">
            Model Pipeline
          </h2>
        </div>
        <button
          onClick={onToggleByok}
          className={`rounded px-2 py-1 text-[10px] font-bold uppercase tracking-wider transition-colors ${
            showByok
              ? "bg-blue-500/20 text-blue-400"
              : "bg-white/5 text-neutral-400 hover:bg-white/10"
          }`}
        >
          BYOK
        </button>
      </div>

      <div className="grid gap-3">
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="pl-1 text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
              Provider
            </label>
            <select
              value={provider.id}
              onChange={(event) =>
                onProviderChange(event.target.value as ProviderId)
              }
              className="w-full appearance-none rounded-xl border border-white/5 bg-white/2 px-3.5 py-2.5 text-sm text-neutral-200 outline-none transition-colors hover:bg-white/4 focus:border-blue-500/50"
            >
              {providers.map((catalogProvider) => (
                <option key={catalogProvider.id} value={catalogProvider.id}>
                  {catalogProvider.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="pl-1 text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
              Model
            </label>
            <select
              value={model.id}
              onChange={(event) => onModelChange(event.target.value)}
              className="w-full appearance-none rounded-xl border border-white/5 bg-white/2 px-3.5 py-2.5 text-sm text-neutral-200 outline-none transition-colors hover:bg-white/4 focus:border-blue-500/50"
            >
              {provider.models.map((providerModel) => (
                <option key={providerModel.id} value={providerModel.id}>
                  {providerModel.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {showByok && (
          <div className="space-y-1.5 rounded-xl border border-blue-500/20 bg-blue-500/5 p-3 animate-in fade-in slide-in-from-top-1">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-blue-400">
                <Key className="h-3 w-3" />
                Bring Your Own Key
              </label>
              {provider.apiKey.docsUrl && (
                <a
                  href={provider.apiKey.docsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[9px] font-bold uppercase text-neutral-400 hover:text-white"
                >
                  Get Key →
                </a>
              )}
            </div>
            <div className="relative">
              <input
                type="password"
                value={apiKeys[provider.id] ?? ""}
                onChange={(event) =>
                  onApiKeyChange(provider.id, event.target.value)
                }
                placeholder={
                  resolvedApiKey && apiKeySource === "env"
                    ? `Using ENV: ${provider.apiKey.envKey}`
                    : `Paste ${provider.label} Key`
                }
                className="w-full rounded-lg border border-blue-500/30 bg-black/40 px-3 py-2 text-sm text-neutral-300 outline-none transition-all placeholder:text-neutral-600 focus:border-blue-500/80"
              />
              {apiKeys[provider.id]?.trim() && (
                <button
                  onClick={() => onClearApiKey(provider.id)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-xs font-medium text-neutral-500 hover:text-red-400"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        )}

        <div className="space-y-1.5">
          <label className="pl-1 text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
            Task Type
          </label>
          <select
            value={activeGenerationType}
            onChange={(event) =>
              onGenerationTypeChange(event.target.value as GenerationType)
            }
            className="w-full appearance-none rounded-xl border border-white/5 bg-white/2 px-3.5 py-2.5 text-sm text-neutral-200 outline-none transition-colors hover:bg-white/4 focus:border-blue-500/50"
          >
            {model.supportsGenerationTypes.map((generationType) => (
              <option key={generationType} value={generationType}>
                {generationTypeLabels[generationType]}
              </option>
            ))}
          </select>
        </div>
      </div>
    </section>
  );
}
