import { AnimatePresence, motion } from "motion/react";
import type { GenerationArtifact } from "../../../types/imageGeneration.ts";
import {
  AlertCircle,
  AudioLines,
  Download,
  Film,
  Image as ImageIcon,
  Sparkles,
} from "lucide-react";

interface GenerationCanvasProps {
  providerLabel: string;
  modelLabel: string;
  isGenerating: boolean;
  resultArtifact: GenerationArtifact | null;
  error: string | null;
  onDownload: () => void;
}

export function GenerationCanvas({
  providerLabel,
  modelLabel,
  isGenerating,
  resultArtifact,
  error,
  onDownload,
}: GenerationCanvasProps) {
  const resultPreviewUrl = resultArtifact?.thumbnailUrl ?? resultArtifact?.url;

  return (
    <div className="relative flex flex-1 items-center justify-center overflow-auto px-6 pb-52 pt-6 no-scrollbar">
      <div className="absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.015)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.015)_1px,transparent_1px)] bg-size-[32px_32px] opacity-40 pointer-events-none" />

      <div className="relative z-10 flex h-full w-full items-center justify-center">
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
                <div className="absolute inset-0 flex items-center justify-center rounded-full bg-blue-500/10 shadow-[0_0_40px_rgba(59,130,246,0.2)]">
                  <Sparkles className="h-8 w-8 animate-pulse text-blue-400" />
                </div>
              </div>
              <h3 className="relative text-xl font-bold tracking-tight text-white">
                <span className="bg-clip-text text-transparent bg-linear-to-r from-blue-400 to-purple-400">
                  Synthesizing Media
                </span>
              </h3>
              <p className="mt-2 font-mono text-sm font-medium uppercase tracking-wide text-neutral-500">
                {providerLabel} :: {modelLabel}
              </p>
            </motion.div>
          ) : resultArtifact ? (
            <motion.div
              key="result"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="group relative flex h-full w-full items-center justify-center"
            >
              <div className="absolute -inset-4 rounded-[3rem] bg-linear-to-r from-blue-500 to-purple-600 opacity-20 blur-3xl transition-opacity group-hover:opacity-30" />
              <div className="relative isolate rounded-3xl bg-[#1A1A1E] p-2 shadow-2xl ring-1 ring-white/10">
                {resultArtifact.kind === "video" ? (
                  <video
                    src={resultArtifact.url}
                    poster={resultArtifact.thumbnailUrl}
                    controls
                    playsInline
                    className="max-h-[80vh] max-w-full rounded-2xl object-contain"
                  />
                ) : resultArtifact.kind === "audio" ? (
                  <div className="flex flex-col items-center gap-6 rounded-2xl bg-[#0E0E11] p-10">
                    <div className="flex h-32 w-32 items-center justify-center rounded-full bg-blue-500/10 ring-1 ring-white/10">
                      <AudioLines className="h-14 w-14 text-blue-300" />
                    </div>
                    <audio
                      src={resultArtifact.url}
                      controls
                      className="w-[min(640px,80vw)]"
                    />
                  </div>
                ) : (
                  <img
                    src={resultPreviewUrl}
                    alt="Generated"
                    className="max-h-[80vh] max-w-full rounded-2xl object-contain"
                  />
                )}
              </div>

              <div className="absolute bottom-6 flex translate-y-4 gap-2 opacity-0 transition-all duration-300 group-hover:translate-y-0 group-hover:opacity-100">
                <button
                  onClick={onDownload}
                  className="flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-bold text-black shadow-xl transition-all hover:scale-105 hover:bg-neutral-200 active:scale-95"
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
                <div className="flex items-center gap-3 text-neutral-600">
                  <ImageIcon className="h-10 w-10" />
                  <Film className="h-10 w-10" />
                </div>
              </div>
              <p className="text-xl font-bold tracking-tight text-neutral-300">
                Media Bay Awaits
              </p>
              <p className="mt-2 max-w-sm text-sm text-neutral-500">
                Formulate your prompt, define parameters, and generate images or
                video on the {providerLabel} cluster.
              </p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
