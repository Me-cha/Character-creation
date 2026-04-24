import { useState } from "react";
import { motion } from "motion/react";
import { AlertCircle, ArrowUp, Loader2, Sparkles } from "lucide-react";
import type { GenerationType } from "../../../types/imageGeneration.ts";
import { promptEnhancementService } from "../../prompt-enhancement/services/promptEnhancementService.ts";

interface PromptComposerProps {
  prompt: string;
  error: string | null;
  isGenerating: boolean;
  providerLabel: string;
  modelLabel: string;
  providerId: string;
  modelId: string;
  generationType: GenerationType;
  parameters?: Record<string, string | number | boolean | string[]>;
  referenceImageCount?: number;
  onPromptChange: (prompt: string) => void;
  onGenerate: () => void;
}

export function PromptComposer({
  prompt,
  error,
  isGenerating,
  providerLabel,
  modelLabel,
  providerId,
  modelId,
  generationType,
  parameters,
  referenceImageCount,
  onPromptChange,
  onGenerate,
}: PromptComposerProps) {
  const [isEnhancing, setIsEnhancing] = useState(false);
  const [enhanceError, setEnhanceError] = useState<string | null>(null);

  const handleEnhance = async () => {
    if (!prompt.trim() || isEnhancing) return;
    setEnhanceError(null);
    setIsEnhancing(true);
    try {
      const result = await promptEnhancementService.enhancePrompt({
        prompt,
        generationType,
        parameters: parameters ?? {},
        referenceImageCount: referenceImageCount ?? 0,
        targetProviderId: providerId,
        targetModelId: modelId,
        useCase: "prompt-enhancement",
      });
      onPromptChange(result.prompt);
    } catch (e) {
      setEnhanceError(
        e instanceof Error ? e.message : "Failed to enhance prompt.",
      );
    } finally {
      setIsEnhancing(false);
    }
  };

  const displayError = error ?? enhanceError;

  return (
    <div className="absolute bottom-0 inset-x-0 z-20 bg-linear-to-t from-black via-black/90 to-transparent px-6 pb-5 pt-8 pointer-events-none">
      <div className="pointer-events-auto mx-auto max-w-3xl">
        {displayError && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="mb-3 flex items-start gap-2 rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-2.5 text-xs text-red-200"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
            <p className="whitespace-pre-wrap leading-relaxed">
              {displayError}
            </p>
          </motion.div>
        )}
        <div className="group relative">
          <div className="absolute -inset-0.5 rounded-2xl bg-linear-to-r from-blue-500/20 to-purple-500/20 opacity-0 blur transition duration-500 group-focus-within:opacity-100"></div>
          <div className="relative flex items-end gap-3 rounded-2xl border border-white/10 bg-[#141417] p-3 shadow-2xl shadow-black/50 ring-1 ring-white/5">
            <textarea
              value={prompt}
              onChange={(event) => onPromptChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                  event.preventDefault();
                  onGenerate();
                }
              }}
              placeholder="Describe the character, pose, lighting, and style..."
              rows={5}
              className="min-h-30 max-h-56 flex-1 resize-none bg-transparent text-sm leading-relaxed text-neutral-200 outline-none placeholder:text-neutral-600"
            />
            <div className="flex shrink-0 flex-col items-center gap-2">
              <span className="text-[10px] font-medium text-neutral-500">
                {prompt.length}
              </span>
              <button
                onClick={handleEnhance}
                disabled={isEnhancing || !prompt.trim()}
                title="Enhance prompt (AI)"
                className={`flex h-10 w-10 items-center justify-center rounded-xl transition-all duration-200 ${
                  isEnhancing || !prompt.trim()
                    ? "cursor-not-allowed bg-white/5 text-neutral-600"
                    : "bg-purple-600/80 text-white shadow-md shadow-purple-500/20 hover:scale-105 hover:bg-purple-500 active:scale-95"
                }`}
              >
                {isEnhancing ? (
                  <Loader2 className="h-4.5 w-4.5 animate-spin" />
                ) : (
                  <Sparkles className="h-4.5 w-4.5" />
                )}
              </button>
              <button
                onClick={onGenerate}
                disabled={isGenerating || !prompt.trim()}
                className={`flex h-10 w-10 items-center justify-center rounded-xl transition-all duration-200 ${
                  isGenerating || !prompt.trim()
                    ? "cursor-not-allowed bg-white/5 text-neutral-600"
                    : "bg-blue-600 text-white shadow-lg shadow-blue-500/30 hover:scale-105 hover:bg-blue-500 hover:shadow-blue-500/50 active:scale-95"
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
              ⌘ + Enter to generate · ✨ to enhance
            </span>
            <span className="text-[10px] text-neutral-600">
              {providerLabel} · {modelLabel}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
