import { useStudioController } from "../hooks/useStudioController.ts";
import { AdvancedConfigSection } from "../components/AdvancedConfigSection.tsx";
import { GenerationCanvas } from "../components/GenerationCanvas.tsx";
import { HistoryDrawer } from "../components/HistoryDrawer.tsx";
import { PromptComposer } from "../components/PromptComposer.tsx";
import { ReferenceImagesSection } from "../components/ReferenceImagesSection.tsx";
import { StudioHeader } from "../components/StudioHeader.tsx";
import { WorkflowConfig } from "../components/WorkflowConfig.tsx";

export function StudioPage() {
  const controller = useStudioController();

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-neutral-950 font-sans text-neutral-100 selection:bg-blue-500/30">
      <StudioHeader
        providerLabel={controller.provider.label}
        hasApiKey={Boolean(controller.resolvedApiKey)}
        historyCount={controller.history.length}
        showHistory={controller.showHistory}
        onToggleHistory={controller.toggleHistory}
      />

      <main className="flex flex-1 flex-col overflow-hidden lg:flex-row">
        <aside className="relative z-20 flex w-full shrink-0 flex-col border-r border-white/5 bg-[#0E0E11] lg:w-110 xl:w-120">
          <div className="flex-1 space-y-8 overflow-y-auto px-5 py-6 no-scrollbar">
            <WorkflowConfig
              provider={controller.provider}
              model={controller.model}
              activeGenerationType={controller.activeGenerationType}
              showByok={controller.showByok}
              resolvedApiKey={controller.resolvedApiKey}
              apiKeySource={controller.apiKeySource}
              apiKeys={controller.apiKeys}
              onProviderChange={controller.selectProvider}
              onModelChange={controller.selectModel}
              onGenerationTypeChange={controller.selectGenerationType}
              onApiKeyChange={controller.setApiKey}
              onClearApiKey={controller.clearApiKey}
              onToggleByok={() => controller.setShowByok(!controller.showByok)}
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
            resultImage={controller.resultImage}
            error={controller.error}
            onDownload={() =>
              controller.resultImage
                ? controller.downloadImage(
                    controller.resultImage,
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
            onPromptChange={controller.setPrompt}
            onGenerate={controller.handleGenerate}
          />
        </section>

        <HistoryDrawer
          showHistory={controller.showHistory}
          history={controller.history}
          onSelect={controller.selectHistoryItem}
        />
      </main>

      <style>{`
        .no-scrollbar::-webkit-scrollbar { display: none; }
        .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
      `}</style>
    </div>
  );
}
