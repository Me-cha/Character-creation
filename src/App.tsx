import { useCallback, useEffect, useState } from "react";
import { useDropzone } from "react-dropzone";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertCircle,
  ArrowUp,
  Cpu,
  Download,
  History,
  Image as ImageIcon,
  Key,
  Loader2,
  Settings2,
  Sparkles,
  Trash2,
  Upload,
  Zap,
} from "lucide-react";
import { ParameterField } from "./components/ParameterField";
import { WorkflowConfig } from "./components/WorkflowConfig";
import { getErrorMessage } from "./services/errorMessage.ts";
import { generateImage } from "./services/imageGenerationFactory";
import {
  generationProviders,
  generationTypeLabels,
  getDefaultParameterValues,
  getModelById,
  getProviderById,
  getProviderEnvApiKey,
  getVisibleParameters,
  isReferenceImageRequired,
} from "./services/providerRegistry";
import type {
  GenerationType,
  ParameterValue,
  ProviderId,
} from "./types/imageGeneration";

const API_KEY_STORAGE_KEY = "character-creation.provider-keys.v1";

interface ReferenceImage {
  id: string;
  name: string;
  dataUrl: string;
}

interface HistoryItem {
  id: string;
  prompt: string;
  imageUrl: string;
  providerLabel: string;
  modelLabel: string;
  generationType: GenerationType;
  timestamp: number;
}

function loadStoredApiKeys(): Partial<Record<ProviderId, string>> {
  if (typeof window === "undefined") return {};
  try {
    const rawValue = window.localStorage.getItem(API_KEY_STORAGE_KEY);
    return rawValue
      ? (JSON.parse(rawValue) as Partial<Record<ProviderId, string>>)
      : {};
  } catch {
    return {};
  }
}

function readFileAsDataUrl(file: File): Promise<ReferenceImage> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve({
        id: `${file.name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name: file.name,
        dataUrl: reader.result as string,
      });
    };
    reader.onerror = () =>
      reject(new Error(`Failed to read ${(file as any).name}.`));
    reader.readAsDataURL(file);
  });
}

export default function App() {
  const defaultProvider = generationProviders[0];
  const defaultModel = defaultProvider.models[0];

  const [prompt, setPrompt] = useState("");
  const [providerId, setProviderId] = useState<ProviderId>(defaultProvider.id);
  const [modelId, setModelId] = useState(defaultModel.id);
  const [generationType, setGenerationType] = useState<GenerationType>(
    defaultModel.defaultGenerationType,
  );
  const [parameterValues, setParameterValues] = useState<
    Record<string, ParameterValue>
  >(() =>
    getDefaultParameterValues(defaultModel, defaultModel.defaultGenerationType),
  );
  const [apiKeys, setApiKeys] = useState<Partial<Record<ProviderId, string>>>(
    () => loadStoredApiKeys(),
  );
  const [referenceImages, setReferenceImages] = useState<ReferenceImage[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [resultImage, setResultImage] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [showByok, setShowByok] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  const provider = getProviderById(providerId) ?? defaultProvider;
  const model = getModelById(provider, modelId) ?? provider.models[0];
  const activeGenerationType = model.supportsGenerationTypes.includes(
    generationType,
  )
    ? generationType
    : model.defaultGenerationType;

  const visibleParameters = getVisibleParameters(model, activeGenerationType);
  const primaryParameters = visibleParameters.filter(
    (p) => p.group !== "additional",
  );
  const additionalParameters = visibleParameters.filter(
    (p) => p.group === "additional",
  );

  const envApiKey = getProviderEnvApiKey(provider);
  const browserApiKey = apiKeys[provider.id]?.trim() ?? "";
  const resolvedApiKey = browserApiKey || envApiKey;
  const apiKeySource = browserApiKey
    ? "browser"
    : envApiKey
      ? "env"
      : "missing";

  const canUploadReferenceImages =
    activeGenerationType === "image-to-image" && model.imageInputs.max > 0;
  const requiresReferenceImage = isReferenceImageRequired(
    model,
    activeGenerationType,
  );

  useEffect(() => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(API_KEY_STORAGE_KEY, JSON.stringify(apiKeys));
    }
  }, [apiKeys]);

  const onDrop = useCallback(
    async (acceptedFiles: File[]) => {
      const availableSlots = Math.max(
        model.imageInputs.max - referenceImages.length,
        0,
      );
      const filesToRead = acceptedFiles.slice(0, availableSlots);
      if (filesToRead.length === 0) return;

      try {
        const nextImages = await Promise.all(
          filesToRead.map(readFileAsDataUrl),
        );
        setReferenceImages((current) => [...current, ...nextImages]);
        setError(null);
      } catch (err) {
        setError(getErrorMessage(err, "Failed to load image."));
      }
    },
    [model.imageInputs.max, referenceImages.length],
  );

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: { "image/*": [] },
    disabled: !canUploadReferenceImages,
    multiple: model.imageInputs.max > 1,
    maxFiles: model.imageInputs.max > 0 ? model.imageInputs.max : 1,
  } as any);

  const handleGenerate = async () => {
    if (!prompt.trim()) return setError("Enter a prompt before generating.");
    if (requiresReferenceImage && referenceImages.length === 0)
      return setError("Upload a reference image.");
    if (!resolvedApiKey.trim())
      return setError(`Add a ${provider.label} API key.`);

    setIsGenerating(true);
    setError(null);
    setResultImage(null);

    try {
      const result = await generateImage({
        providerId: provider.id,
        modelId: model.id,
        generationType: activeGenerationType,
        prompt: prompt.trim(),
        apiKey: resolvedApiKey.trim(),
        referenceImages: canUploadReferenceImages
          ? referenceImages.map((img) => img.dataUrl)
          : [],
        parameters: parameterValues,
      });

      setResultImage(result.imageUrl);
      setHistory((cur) =>
        [
          {
            id: `${Date.now()}`,
            prompt: prompt.trim(),
            imageUrl: result.imageUrl,
            providerLabel: provider.label,
            modelLabel: model.label,
            generationType: activeGenerationType,
            timestamp: Date.now(),
          },
          ...cur,
        ].slice(0, 12),
      );

      // Save output locally
      fetch("/api/save-output", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageDataUrl: result.imageUrl,
          payload: {
            prompt: prompt.trim(),
            provider: provider.id,
            providerLabel: provider.label,
            model: model.id,
            modelLabel: model.label,
            generationType: activeGenerationType,
            parameters: parameterValues,
            timestamp: new Date().toISOString(),
          },
        }),
      }).catch(() => {
        /* best-effort save */
      });
    } catch (err) {
      setError(getErrorMessage(err, "Failed to generate image."));
    } finally {
      setIsGenerating(false);
    }
  };

  const downloadImage = (url: string, name: string) => {
    const link = document.createElement("a");
    link.href = url;
    link.download = `${name}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#0A0A0C] text-neutral-100 selection:bg-blue-500/30 font-sans">
      <header className="relative z-50 flex h-14 shrink-0 items-center justify-between border-b border-white/[0.05] bg-[#0A0A0C]/80 px-5 shadow-sm backdrop-blur-xl font-medium">
        <div className="flex items-center gap-3 w-64 text-sm tracking-tight text-white/90">
          <div className="hidden items-center justify-center rounded-lg bg-linear-to-br from-blue-500 to-indigo-600 p-1.5 shadow-xs shadow-blue-500/20 sm:flex">
            <Sparkles className="h-4 w-4 text-white" />
          </div>
          AI Persona Studio
        </div>

        <div className="flex items-center justify-center gap-1.5 md:gap-3 text-[11px] font-medium tracking-wide">
          <div className="hidden items-center gap-1.5 rounded-full border border-white/5 bg-white/[0.02] px-3 py-1 text-neutral-300 md:flex">
            <Cpu className="h-3.5 w-3.5 text-blue-400" />
            {provider.label}
          </div>
          <div
            className={`flex items-center gap-1.5 rounded-full border px-3 py-1 ${
              resolvedApiKey
                ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-400"
                : "border-amber-500/20 bg-amber-500/10 text-amber-400"
            }`}
          >
            <Key className="h-3 w-3" />
            {resolvedApiKey ? `Key Active` : "Key Required"}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowHistory((v) => !v)}
            className={`relative flex items-center gap-2 rounded-lg border px-3 py-1.5 text-[11px] font-medium tracking-wide transition-all duration-200 ${
              showHistory
                ? "border-blue-500/30 bg-blue-500/10 text-blue-400"
                : "border-white/10 bg-white/5 text-neutral-400 hover:text-white hover:bg-white/10"
            }`}
          >
            <History className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">History</span>
            {history.length > 0 && (
              <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-blue-500/20 px-1 text-[9px] font-bold text-blue-400">
                {history.length}
              </span>
            )}
          </button>
        </div>
      </header>

      <main className="flex flex-1 flex-col lg:flex-row overflow-hidden">
        {/* LEFT SIDEBAR: CONTROLS */}
        <aside className="w-full shrink-0 border-r border-white/[0.05] bg-[#0E0E11] lg:w-[440px] xl:w-[480px] flex flex-col relative z-20">
          {/* SCROLLABLE CONFIG AREA */}
          <div className="flex-1 overflow-y-auto px-5 py-6 no-scrollbar space-y-8">
            <WorkflowConfig
              provider={provider}
              model={model}
              activeGenerationType={activeGenerationType}
              setProviderId={setProviderId}
              setModelId={setModelId}
              setGenerationType={setGenerationType}
              setParameterValues={setParameterValues}
              setReferenceImages={setReferenceImages}
              showByok={showByok}
              setShowByok={setShowByok}
              resolvedApiKey={resolvedApiKey}
              apiKeySource={apiKeySource}
              apiKeys={apiKeys}
              setApiKeys={setApiKeys}
            />

            {/* REFERENCES */}
            {canUploadReferenceImages && (
              <section className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-6 w-6 items-center justify-center rounded bg-emerald-500/10">
                      <ImageIcon className="h-3.5 w-3.5 text-emerald-400" />
                    </div>
                    <h2 className="text-[13px] font-bold uppercase tracking-widest text-neutral-300">
                      References
                    </h2>
                  </div>
                  {referenceImages.length > 0 && (
                    <button
                      onClick={() => setReferenceImages([])}
                      className="text-[10px] font-bold uppercase tracking-wider text-red-400 transition-colors hover:text-red-300"
                    >
                      Clear
                    </button>
                  )}
                </div>

                <div
                  {...getRootProps()}
                  className={`group relative cursor-pointer overflow-hidden rounded-2xl border-2 border-dashed transition-all ${
                    isDragActive
                      ? "border-emerald-500 bg-emerald-500/5"
                      : "border-white/10 bg-white/[0.01] hover:border-emerald-500/30 hover:bg-white/[0.02]"
                  } p-6 flex flex-col items-center justify-center text-center gap-3`}
                >
                  <input {...getInputProps()} />
                  <div className="rounded-full bg-white/5 p-3 group-hover:scale-110 transition-transform duration-300">
                    <Upload className="h-5 w-5 text-neutral-400" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-neutral-300">
                      Drop constraint maps here
                    </p>
                    <p className="text-xs text-neutral-500">
                      Supports PNG, JPG up to {model.imageInputs.max} poses.
                    </p>
                  </div>
                </div>

                {referenceImages.length > 0 && (
                  <div className="grid grid-cols-3 gap-3">
                    {referenceImages.map((img) => (
                      <div
                        key={img.id}
                        className="group relative aspect-square overflow-hidden rounded-xl border border-white/10 bg-black"
                      >
                        <img
                          src={img.dataUrl}
                          alt={img.name}
                          className="h-full w-full object-cover"
                        />
                        <button
                          onClick={() =>
                            setReferenceImages((c) =>
                              c.filter((i) => i.id !== img.id),
                            )
                          }
                          className="absolute right-1 top-1 rounded-md bg-black/60 p-1.5 text-white backdrop-blur-md transition-opacity opacity-0 group-hover:opacity-100 hover:bg-red-500/80"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* CONFIGURATION */}
            <section className="space-y-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-6 w-6 items-center justify-center rounded bg-orange-500/10">
                  <Settings2 className="h-3.5 w-3.5 text-orange-400" />
                </div>
                <h2 className="text-[13px] font-bold uppercase tracking-widest text-neutral-300">
                  Advanced Config
                </h2>
              </div>
              <div className="space-y-3">
                {primaryParameters.map((p) => (
                  <div key={p.key}>
                    <ParameterField
                      definition={p}
                      value={parameterValues[p.key]}
                      onChange={(val) =>
                        setParameterValues((cur) => ({ ...cur, [p.key]: val }))
                      }
                    />
                  </div>
                ))}
              </div>

              {additionalParameters.length > 0 && (
                <details className="group rounded-xl border border-white/5 bg-white/[0.01]">
                  <summary className="cursor-pointer select-none px-4 py-3 text-xs font-semibold uppercase tracking-wider text-neutral-400 transition-colors hover:text-neutral-200">
                    Additional Options
                  </summary>
                  <div className="space-y-3 p-4 pt-0">
                    {additionalParameters.map((p) => (
                      <div key={p.key}>
                        <ParameterField
                          definition={p}
                          value={parameterValues[p.key]}
                          onChange={(val) =>
                            setParameterValues((cur) => ({
                              ...cur,
                              [p.key]: val,
                            }))
                          }
                        />
                      </div>
                    ))}
                  </div>
                </details>
              )}
            </section>
          </div>
        </aside>

        {/* CENTER: CANVAS */}
        <section className="relative flex flex-1 flex-col bg-black overflow-hidden">
          {/* Subtle Grid overlay for pro feel */}
          <div className="absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.015)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.015)_1px,transparent_1px)] bg-[size:32px_32px] opacity-40 pointer-events-none" />

          <div className="flex flex-1 items-center justify-center p-6 pb-52 relative z-10 w-full overflow-auto no-scrollbar">
            <AnimatePresence mode="wait">
              {isGenerating ? (
                <motion.div
                  key="loading"
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  className="flex flex-col items-center justify-center text-center"
                >
                  <div className="relative mb-6 h-28 w-28">
                    <div className="absolute inset-0 animate-[spin_2s_linear_infinite] rounded-full border border-dashed border-blue-500/50" />
                    <div className="absolute inset-2 animate-[spin_3s_linear_infinite_reverse] rounded-full border border-dotted border-purple-500/50" />
                    <div className="absolute inset-0 flex items-center justify-center bg-blue-500/10 rounded-full shadow-[0_0_40px_rgba(59,130,246,0.2)]">
                      <Sparkles className="h-8 w-8 text-blue-400 animate-pulse" />
                    </div>
                  </div>
                  <h3 className="text-xl font-bold tracking-tight text-white relative">
                    <span className="bg-clip-text text-transparent bg-gradient-to-r from-blue-400 to-purple-400">
                      Synthesizing Visuals
                    </span>
                  </h3>
                  <p className="mt-2 text-sm text-neutral-500 font-medium tracking-wide font-mono uppercase">
                    {provider.label} :: {model.label}
                  </p>
                </motion.div>
              ) : resultImage ? (
                <motion.div
                  key="result"
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="group relative flex items-center justify-center w-full h-full"
                >
                  {/* Generative ambient glow behind the main image */}
                  <div className="absolute -inset-4 bg-gradient-to-r from-blue-500 to-purple-600 opacity-20 blur-3xl transition-opacity group-hover:opacity-30 rounded-[3rem]" />
                  <div className="relative rounded-3xl bg-[#1A1A1E] p-2 ring-1 ring-white/10 shadow-2xl isolate">
                    <img
                      src={resultImage}
                      alt="Generated"
                      className="rounded-2xl object-contain max-h-[80vh] max-w-full"
                    />
                  </div>

                  {/* Floating actions */}
                  <div className="absolute bottom-6 flex gap-2 opacity-0 transition-all duration-300 translate-y-4 group-hover:opacity-100 group-hover:translate-y-0">
                    <button
                      onClick={() =>
                        downloadImage(
                          resultImage,
                          `${provider.id}-${Date.now()}`,
                        )
                      }
                      className="flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-bold text-black shadow-xl hover:bg-neutral-200 hover:scale-105 active:scale-95 transition-all"
                    >
                      <Download className="h-4 w-4" /> Download Artifact
                    </button>
                  </div>
                </motion.div>
              ) : error ? (
                <motion.div
                  key="error"
                  initial={{ opacity: 0, scale: 0.98 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="flex max-w-2xl flex-col items-center text-center"
                >
                  <div className="mb-6 rounded-full border border-red-500/20 bg-red-500/10 p-5 shadow-[0_0_50px_rgba(239,68,68,0.12)]">
                    <AlertCircle className="h-10 w-10 text-red-400" />
                  </div>
                  <p className="text-xl font-bold tracking-tight text-red-100">
                    Generation Failed
                  </p>
                  <p className="mt-3 max-w-xl whitespace-pre-wrap rounded-2xl border border-red-500/15 bg-red-500/5 px-5 py-4 text-sm leading-relaxed text-red-100/90">
                    {error}
                  </p>
                </motion.div>
              ) : (
                <motion.div
                  key="empty"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="flex flex-col items-center text-center opacity-40 mix-blend-screen"
                >
                  <div className="mb-6 rounded-3xl bg-neutral-900/50 p-6 ring-1 ring-white/10">
                    <ImageIcon className="h-12 w-12 text-neutral-600" />
                  </div>
                  <p className="text-xl font-bold tracking-tight text-neutral-300">
                    Canvas Awaits
                  </p>
                  <p className="mt-2 max-w-sm text-sm text-neutral-500">
                    Formulate your prompt, define parameters, and initialize
                    synthesis on the {provider.label} cluster.
                  </p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* BOTTOM CENTER: PROMPT BAR */}
          <div className="absolute bottom-0 inset-x-0 z-20 px-6 pb-5 pt-8 bg-gradient-to-t from-black via-black/90 to-transparent pointer-events-none">
            <div className="pointer-events-auto mx-auto max-w-3xl">
              {error && (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="mb-3 flex items-start gap-2 rounded-xl bg-red-500/10 border border-red-500/20 px-4 py-2.5 text-xs text-red-200"
                >
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
                  <p className="whitespace-pre-wrap leading-relaxed">{error}</p>
                </motion.div>
              )}
              <div className="relative group">
                <div className="absolute -inset-0.5 rounded-2xl bg-gradient-to-r from-blue-500/20 to-purple-500/20 opacity-0 blur transition duration-500 group-focus-within:opacity-100"></div>
                <div className="relative flex items-end gap-3 rounded-2xl border border-white/10 bg-[#141417] p-3 shadow-2xl shadow-black/50 ring-1 ring-white/5">
                  <textarea
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                        e.preventDefault();
                        handleGenerate();
                      }
                    }}
                    placeholder="Describe the character, pose, lighting, and style..."
                    rows={5}
                    className="flex-1 resize-none bg-transparent text-sm leading-relaxed text-neutral-200 outline-none placeholder:text-neutral-600 min-h-[120px] max-h-56"
                  />
                  <div className="flex flex-col items-center gap-2 shrink-0">
                    <span className="text-[10px] font-medium text-neutral-500">
                      {prompt.length}
                    </span>
                    <button
                      onClick={handleGenerate}
                      disabled={isGenerating || !prompt.trim()}
                      className={`flex h-10 w-10 items-center justify-center rounded-xl transition-all duration-200 ${
                        isGenerating || !prompt.trim()
                          ? "bg-white/5 text-neutral-600 cursor-not-allowed"
                          : "bg-blue-600 text-white shadow-lg shadow-blue-500/30 hover:bg-blue-500 hover:shadow-blue-500/50 hover:scale-105 active:scale-95"
                      }`}
                    >
                      {isGenerating ? (
                        <Loader2 className="h-4.5 w-4.5 animate-spin" />
                      ) : (
                        <ArrowUp className="h-4.5 w-4.5" />
                      )}
                    </button>
                  </div>
                </div>
                <div className="mt-2 flex items-center justify-between px-1">
                  <span className="text-[10px] text-neutral-600">
                    ⌘ + Enter to generate
                  </span>
                  <span className="text-[10px] text-neutral-600">
                    {provider.label} · {model.label}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* RIGHT DRAWER: HISTORY */}
        <AnimatePresence>
          {showHistory && (
            <motion.aside
              initial={{ width: 0, opacity: 0 }}
              animate={{ width: 280, opacity: 1 }}
              exit={{ width: 0, opacity: 0 }}
              transition={{ duration: 0.25, ease: "easeInOut" }}
              className="shrink-0 overflow-hidden border-l border-white/[0.05] bg-[#0E0E11]"
            >
              <div className="flex h-full w-[280px] flex-col">
                <div className="flex items-center gap-2 border-b border-white/[0.05] px-4 py-3">
                  <History className="h-4 w-4 text-neutral-400" />
                  <span className="text-xs font-bold uppercase tracking-widest text-neutral-300">
                    History
                  </span>
                </div>
                <div className="flex-1 overflow-y-auto p-3 space-y-2 no-scrollbar">
                  {history.length === 0 ? (
                    <div className="flex flex-col items-center justify-center h-full text-center px-4 opacity-50">
                      <History className="h-8 w-8 text-neutral-600 mb-3" />
                      <p className="text-xs font-medium text-neutral-500">
                        No generations yet
                      </p>
                      <p className="text-[10px] text-neutral-600 mt-1">
                        Your generated images will appear here
                      </p>
                    </div>
                  ) : (
                    history.map((item) => (
                      <button
                        key={item.id}
                        onClick={() => setResultImage(item.imageUrl)}
                        className="group relative w-full overflow-hidden rounded-xl border border-white/10 bg-black transition-all hover:border-blue-500/30 hover:ring-1 hover:ring-blue-500/20 focus:outline-none"
                      >
                        <div className="aspect-square w-full overflow-hidden">
                          <img
                            src={item.imageUrl}
                            alt={item.prompt}
                            className="h-full w-full object-cover transition-transform group-hover:scale-105"
                          />
                        </div>
                        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent flex flex-col justify-end p-3 opacity-0 group-hover:opacity-100 transition-opacity">
                          <span className="text-[10px] font-bold text-blue-400 uppercase">
                            {item.modelLabel}
                          </span>
                          <span className="text-[10px] text-neutral-400 truncate mt-0.5">
                            {item.prompt.slice(0, 60)}...
                          </span>
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </div>
            </motion.aside>
          )}
        </AnimatePresence>
      </main>
      <style>{`
         .no-scrollbar::-webkit-scrollbar { display: none; }
         .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
      `}</style>
    </div>
  );
}
