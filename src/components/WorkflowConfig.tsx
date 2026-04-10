import { Sliders, Key } from "lucide-react";
import { generationProviders, generationTypeLabels, getDefaultParameterValues, getProviderById, getModelById, getProviderEnvApiKey } from "../services/providerRegistry";
import type { ProviderId, GenerationType, ProviderDefinition, ProviderModelDefinition } from "../types/imageGeneration";

export function WorkflowConfig({
  provider,
  model,
  activeGenerationType,
  setProviderId,
  setModelId,
  setGenerationType,
  setParameterValues,
  setReferenceImages,
  showByok,
  setShowByok,
  resolvedApiKey,
  apiKeySource,
  apiKeys,
  setApiKeys,
}: any) {
  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
         <div className="flex items-center gap-2.5">
           <div className="flex h-6 w-6 items-center justify-center rounded bg-blue-500/10">
             <Sliders className="h-3.5 w-3.5 text-blue-400" />
           </div>
           <h2 className="text-[13px] font-bold uppercase tracking-widest text-neutral-300">Model Pipeline</h2>
         </div>
         <button onClick={() => setShowByok(!showByok)} className={`px-2 py-1 rounded text-[10px] font-bold tracking-wider uppercase transition-colors ${showByok ? 'bg-blue-500/20 text-blue-400' : 'bg-white/5 text-neutral-400 hover:bg-white/10'}`}>
            BYOK
         </button>
      </div>

      <div className="grid gap-3">
        <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
            <label className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500 pl-1">Provider</label>
            <div className="relative">
              <select
                  value={provider.id}
                  onChange={(e) => {
                    const nextId = e.target.value as ProviderId;
                    setProviderId(nextId);
                    const nextProv = getProviderById(nextId);
                    if(nextProv) {
                        const nextMod = nextProv.models[0];
                        setModelId(nextMod.id);
                        setGenerationType(nextMod.defaultGenerationType);
                        setParameterValues(getDefaultParameterValues(nextMod, nextMod.defaultGenerationType));
                    }
                    setReferenceImages([]);
                  }}
                  className="w-full appearance-none rounded-xl border border-white/5 bg-white/[0.02] px-3.5 py-2.5 text-sm text-neutral-200 outline-none transition-colors hover:bg-white/[0.04] focus:border-blue-500/50"
              >
                  {generationProviders.map((p) => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                  ))}
              </select>
            </div>
            </div>
            
            <div className="space-y-1.5">
            <label className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500 pl-1">Model</label>
            <div className="relative">
              <select
                  value={model.id}
                  onChange={(e) => {
                     const nMod = getModelById(provider, e.target.value);
                     if(nMod) {
                         setModelId(nMod.id);
                         const nGen = nMod.supportsGenerationTypes.includes(activeGenerationType) ? activeGenerationType : nMod.defaultGenerationType;
                         setGenerationType(nGen);
                         setParameterValues((c: any) => getDefaultParameterValues(nMod, nGen, c));
                         setReferenceImages([]);
                     }
                  }}
                  className="w-full appearance-none rounded-xl border border-white/5 bg-white/[0.02] px-3.5 py-2.5 text-sm text-neutral-200 outline-none transition-colors hover:bg-white/[0.04] focus:border-blue-500/50"
              >
                  {provider.models.map((m) => (
                  <option key={m.id} value={m.id}>{m.label}</option>
                  ))}
              </select>
            </div>
            </div>
        </div>

        {showByok && (
            <div className="animate-in fade-in slide-in-from-top-1 space-y-1.5 rounded-xl border border-blue-500/20 bg-blue-500/5 p-3">
                <div className="flex items-center justify-between">
                    <label className="text-[10px] flex items-center gap-1.5 font-semibold uppercase tracking-wider text-blue-400">
                        <Key className="h-3 w-3" />
                        Bring Your Own Key
                    </label>
                    {provider.apiKey.docsUrl && (
                        <a href={provider.apiKey.docsUrl} target="_blank" rel="noopener noreferrer" className="text-[9px] uppercase font-bold text-neutral-400 hover:text-white">
                            Get Key →
                        </a>
                    )}
                </div>
                <div className="relative">
                    <input
                        type="password"
                        value={apiKeys[provider.id] ?? ""}
                        onChange={(e) => setApiKeys((cur: any) => ({ ...cur, [provider.id]: e.target.value }))}
                        placeholder={resolvedApiKey && apiKeySource === 'env' ? `Using ENV: ${provider.apiKey.envKey}` : `Paste ${provider.label} Key`}
                        className="w-full rounded-lg border border-blue-500/30 bg-black/40 px-3 py-2 text-sm text-neutral-300 outline-none transition-all placeholder:text-neutral-600 focus:border-blue-500/80"
                    />
                     {apiKeys[provider.id]?.trim() && (
                        <button onClick={() => setApiKeys((c: any) => ({ ...c, [provider.id]: "" }))} className="absolute right-2 top-1/2 -translate-y-1/2 text-xs font-medium text-neutral-500 hover:text-red-400">
                            Clear
                        </button>
                     )}
                </div>
            </div>
        )}
        
        <div className="space-y-1.5">
          <label className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500 pl-1">Task Type</label>
          <select
            value={activeGenerationType}
            onChange={(e) => {
                const nGen = e.target.value as GenerationType;
                setGenerationType(nGen);
                setParameterValues((c: any) => getDefaultParameterValues(model, nGen, c));
                setReferenceImages([]);
            }}
            className="w-full appearance-none rounded-xl border border-white/5 bg-white/[0.02] px-3.5 py-2.5 text-sm text-neutral-200 outline-none transition-colors hover:bg-white/[0.04] focus:border-blue-500/50"
          >
            {model.supportsGenerationTypes.map((type) => (
              <option key={type} value={type}>{generationTypeLabels[type]}</option>
            ))}
          </select>
        </div>
      </div>
    </section>
  );
}
