import {
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom";
import { AppShell, type NavId } from "./shell/AppShell.tsx";
import { StudioPage } from "./features/studio/pages/StudioPage.tsx";
import { PostCreatorPage } from "./features/post-creator/pages/PostCreatorPage.tsx";
import { CharactersPage } from "./features/characters/pages/CharactersPage.tsx";
import { DatasetDetailPage } from "./features/datasets/pages/DatasetDetailPage.tsx";
import { LoraJobsPage } from "./features/lora-jobs/pages/LoraJobsPage.tsx";
import { HistoryPage } from "./features/history/pages/HistoryPage.tsx";
import { SettingsPage } from "./features/settings/pages/SettingsPage.tsx";

const NAV_PATHS: Record<NavId, string> = {
  image: "/image",
  video: "/video",
  audio: "/audio",
  speech: "/speech",
  posts: "/posts",
  characters: "/characters",
  datasets: "/datasets",
  jobs: "/jobs",
  history: "/history",
  settings: "/settings",
};

const NAV_BY_SEGMENT: Record<string, NavId> = {
  image: "image",
  video: "video",
  audio: "audio",
  speech: "speech",
  posts: "posts",
  characters: "characters",
  datasets: "datasets",
  jobs: "jobs",
  history: "history",
  settings: "settings",
};

function activeNavFromPath(pathname: string): NavId {
  const firstSegment = pathname.split("/").filter(Boolean)[0];
  return (firstSegment && NAV_BY_SEGMENT[firstSegment]) || "posts";
}

function PostCreatorRoute() {
  const navigate = useNavigate();
  const { sessionId } = useParams<{ sessionId: string }>();

  return (
    <PostCreatorPage
      sessionId={sessionId ?? null}
      onSelectSessionRoute={(nextSessionId) => {
        navigate(nextSessionId ? `/posts/${nextSessionId}` : "/posts");
      }}
    />
  );
}

function CharactersRoute() {
  const navigate = useNavigate();

  return (
    <CharactersPage
      onOpenDataset={(characterId) => navigate(`/datasets/${characterId}`)}
    />
  );
}

function DatasetRoute() {
  const navigate = useNavigate();
  const { characterId } = useParams<{ characterId: string }>();

  return (
    <DatasetDetailPage
      characterId={characterId ?? null}
      onBack={() => navigate("/characters")}
      onSelectCharacter={(id) => navigate(`/datasets/${id}`)}
      onJobStarted={(jobId) => navigate(`/jobs/${jobId}`)}
    />
  );
}

function JobsRoute() {
  const navigate = useNavigate();
  const { jobId } = useParams<{ jobId: string }>();

  return (
    <LoraJobsPage
      activeJobId={jobId ?? null}
      onSelectJob={(nextJobId) => navigate(`/jobs/${nextJobId}`)}
    />
  );
}

export default function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const active = activeNavFromPath(location.pathname);

  return (
    <AppShell active={active} onNavigate={(id) => navigate(NAV_PATHS[id])}>
      <Routes>
        <Route path="/" element={<Navigate to="/posts" replace />} />

        <Route path="/posts">
          <Route index element={<PostCreatorRoute />} />
          <Route path=":sessionId" element={<PostCreatorRoute />} />
        </Route>

        <Route path="/image" element={<StudioPage serviceMode="image" />} />
        <Route path="/video" element={<StudioPage serviceMode="video" />} />
        <Route path="/audio" element={<StudioPage serviceMode="audio" />} />
        <Route
          path="/speech"
          element={<StudioPage serviceMode="speech" />}
        />

        <Route path="/characters" element={<CharactersRoute />} />

        <Route path="/datasets">
          <Route index element={<DatasetRoute />} />
          <Route path=":characterId" element={<DatasetRoute />} />
        </Route>

        <Route path="/jobs">
          <Route index element={<JobsRoute />} />
          <Route path=":jobId" element={<JobsRoute />} />
        </Route>

        <Route path="/history" element={<HistoryPage />} />
        <Route path="/settings" element={<SettingsPage />} />

        <Route path="*" element={<Navigate to="/posts" replace />} />
      </Routes>
    </AppShell>
  );
}
