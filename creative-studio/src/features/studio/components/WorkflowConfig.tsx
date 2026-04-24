import { Sliders } from "lucide-react";
import type {
  GenerationType,
  ProviderDefinition,
  ProviderId,
  ProviderModelDefinition,
} from "../../../types/imageGeneration.ts";
import { generationTypeLabels } from "../services/providerCatalogRegistry.ts";

interface WorkflowConfigProps {
  providers: ProviderDefinition[];
  provider: ProviderDefinition;
  model: ProviderModelDefinition;
  activeGenerationType: GenerationType;
  onProviderChange: (providerId: ProviderId) => void;
  onModelChange: (modelId: string) => void;
  onGenerationTypeChange: (generationType: GenerationType) => void;
}

export function WorkflowConfig({
  providers,
  provider,
  model,
  activeGenerationType,
  onProviderChange,
  onModelChange,
  onGenerationTypeChange,
}: WorkflowConfigProps) {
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

        {/* API keys are managed in the Settings tab (sidebar). */}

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
