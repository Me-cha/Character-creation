import { useState } from "react";
import { AppShell, type NavId } from "./shell/AppShell.tsx";
import { StudioPage } from "./features/studio/pages/StudioPage.tsx";
import { CharactersPage } from "./features/character-creation/pages/CharactersPage.tsx";
import { DatasetDetailPage } from "./features/character-creation/pages/DatasetDetailPage.tsx";
import { LoraJobsPage } from "./features/character-creation/pages/LoraJobsPage.tsx";
import { HistoryPage } from "./features/character-creation/pages/HistoryPage.tsx";

export default function App() {
  const [active, setActive] = useState<NavId>("image");
  const [selectedCharacterId, setSelectedCharacterId] = useState<string | null>(
    null,
  );
  const [activeJobId, setActiveJobId] = useState<string | null>(null);

  return (
    <AppShell active={active} onNavigate={setActive}>
      {active === "image" && <StudioPage serviceMode="image" />}
      {active === "video" && <StudioPage serviceMode="video" />}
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
          onJobStarted={(jobId) => {
            setActiveJobId(jobId);
            setActive("jobs");
          }}
        />
      )}
      {active === "jobs" && <LoraJobsPage activeJobId={activeJobId} />}
      {active === "history" && <HistoryPage />}
    </AppShell>
  );
}
