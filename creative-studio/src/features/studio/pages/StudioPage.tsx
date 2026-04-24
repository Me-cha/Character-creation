import { History } from "lucide-react";
import { useStudioController } from "../hooks/useStudioController.ts";
import { AdvancedConfigSection } from "../components/AdvancedConfigSection.tsx";
import { ActiveJobsIndicator } from "../components/ActiveJobsIndicator.tsx";
import { GenerationCanvas } from "../components/GenerationCanvas.tsx";
import { HistoryDrawer } from "../components/HistoryDrawer.tsx";
import { PromptComposer } from "../components/PromptComposer.tsx";
import { ReferenceImagesSection } from "../components/ReferenceImagesSection.tsx";
import { WorkflowConfig } from "../components/WorkflowConfig.tsx";

interface StudioPageProps {
  serviceMode: "image" | "video" | "audio" | "speech";
}

export function StudioPage({ serviceMode }: StudioPageProps) {
  const controller = useStudioController(serviceMode);

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-neutral-950 font-sans text-neutral-100 selection:bg-blue-500/30">
      <main className="flex flex-1 flex-col overflow-hidden lg:flex-row">
        <aside className="relative z-20 flex w-full shrink-0 flex-col border-r border-white/5 bg-[#0E0E11] lg:w-110 xl:w-120">
          <div className="flex-1 space-y-8 overflow-y-auto px-5 py-6 no-scrollbar">
            <WorkflowConfig
              providers={controller.providers}
              provider={controller.provider}
              model={controller.model}
              activeGenerationType={controller.activeGenerationType}
              onProviderChange={controller.selectProvider}
              onModelChange={controller.selectModel}
              onGenerationTypeChange={controller.selectGenerationType}
            />

            {controller.canUploadReferenceImages && (
              <ReferenceImagesSection
                rootProps={controller.dropzone.getRootProps()}
                inputProps={controller.dropzone.getInputProps()}
                isDragActive={controller.dropzone.isDragActive}
                maxFiles={controller.model.imageInputs.max}
                referenceImages={controller.referenceImages}
                onClear={controller.clearReferenceImages}
                onRemove={controller.removeReferenceImage}
              />
            )}

            <AdvancedConfigSection
              primaryParameters={controller.primaryParameters}
              additionalParameters={controller.additionalParameters}
              parameterValues={controller.parameterValues}
              onParameterChange={controller.setParameterValue}
            />
          </div>
        </aside>

        <section className="relative flex flex-1 flex-col overflow-hidden bg-black">
          <GenerationCanvas
            providerLabel={controller.provider.label}
            modelLabel={controller.model.label}
            isGenerating={controller.isGenerating}
            resultArtifact={controller.resultArtifact}
            error={controller.error}
            onDownload={() =>
              controller.resultArtifact
                ? controller.downloadArtifact(
                    controller.resultArtifact,
                    `${controller.provider.id}-${Date.now()}`,
                  )
                : undefined
            }
          />
          <PromptComposer
            prompt={controller.prompt}
            error={controller.error}
            isGenerating={controller.isGenerating}
            providerLabel={controller.provider.label}
            modelLabel={controller.model.label}
            providerId={controller.provider.id}
            modelId={controller.model.id}
            generationType={controller.activeGenerationType}
            parameters={
              controller.parameterValues as Record<
                string,
                string | number | boolean
              >
            }
            referenceImageCount={controller.referenceImages.length}
            onPromptChange={controller.setPrompt}
            onGenerate={controller.handleGenerate}
          />
        </section>

        <HistoryDrawer
          showHistory={controller.showHistory}
          history={controller.history}
          onSelect={controller.selectHistoryItem}
          onClose={controller.toggleHistory}
        />

        {!controller.showHistory && (
          <button
            type="button"
            onClick={controller.toggleHistory}
            aria-label="Open history"
            className="fixed right-4 top-4 z-50 flex items-center gap-2 rounded-full border border-white/10 bg-neutral-950/60 px-3.5 py-2 text-xs font-medium text-neutral-300 backdrop-blur-xl transition-all hover:border-white/20 hover:bg-white/5 lg:top-5 lg:right-5"
          >
            <History className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">History</span>
            {controller.history.length > 0 && (
              <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-white/10 px-1.5 text-[10px] font-semibold text-neutral-200">
                {controller.history.length}
              </span>
            )}
          </button>
        )}

        <ActiveJobsIndicator
          jobs={controller.activeJobs}
          offsetHistoryButton={!controller.showHistory}
        />
      </main>

      <style>{`
        .no-scrollbar::-webkit-scrollbar { display: none; }
        .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
      `}</style>
    </div>
  );
}
