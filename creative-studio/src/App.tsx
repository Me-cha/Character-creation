import { useState } from "react";
import { AppShell, type NavId } from "./shell/AppShell.tsx";
import { StudioPage } from "./features/studio/pages/StudioPage.tsx";
import { PostCreatorPage } from "./features/post-creator/pages/PostCreatorPage.tsx";
import { CharactersPage } from "./features/characters/pages/CharactersPage.tsx";
import { DatasetDetailPage } from "./features/datasets/pages/DatasetDetailPage.tsx";
import { LoraJobsPage } from "./features/lora-jobs/pages/LoraJobsPage.tsx";
import { HistoryPage } from "./features/history/pages/HistoryPage.tsx";
import { SettingsPage } from "./features/settings/pages/SettingsPage.tsx";

export default function App() {
  const [active, setActive] = useState<NavId>("posts");
  const [selectedCharacterId, setSelectedCharacterId] = useState<string | null>(
    null,
  );
  const [activeJobId, setActiveJobId] = useState<string | null>(null);

  return (
    <AppShell active={active} onNavigate={setActive}>
      {active === "image" && <StudioPage serviceMode="image" />}
      {active === "video" && <StudioPage serviceMode="video" />}
      {active === "audio" && <StudioPage serviceMode="audio" />}
      {active === "speech" && <StudioPage serviceMode="speech" />}
      {active === "posts" && <PostCreatorPage />}
      {active === "characters" && (
        <CharactersPage
          onOpenDataset={(id) => {
            setSelectedCharacterId(id);
            setActive("datasets");
          }}
        />
      )}
      {active === "datasets" && (
        <DatasetDetailPage
          characterId={selectedCharacterId}
          onBack={() => setActive("characters")}
          onSelectCharacter={(id) => setSelectedCharacterId(id)}
          onJobStarted={(jobId) => {
            setActiveJobId(jobId);
            setActive("jobs");
          }}
        />
      )}
      {active === "jobs" && <LoraJobsPage activeJobId={activeJobId} />}
      {active === "history" && <HistoryPage />}
      {active === "settings" && <SettingsPage />}
    </AppShell>
  );
}
