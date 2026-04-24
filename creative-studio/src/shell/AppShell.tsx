import { useState, type ReactNode } from "react";
import {
  AudioLines,
  Clapperboard,
  Database,
  History as HistoryIcon,
  Image as ImageIcon,
  Menu,
  Mic,
  Newspaper,
  Settings as SettingsIcon,
  UserSquare2,
  Workflow,
  X,
} from "lucide-react";

export type NavId =
  | "image"
  | "video"
  | "audio"
  | "speech"
  | "posts"
  | "characters"
  | "datasets"
  | "jobs"
  | "history"
  | "settings";

const NAV_ITEMS: Array<{
  id: NavId;
  label: string;
  icon: typeof ImageIcon;
  description: string;
}> = [
  {
    id: "posts",
    label: "Post Creator",
    icon: Newspaper,
    description: "Content planning",
  },
  {
    id: "image",
    label: "Image",
    icon: ImageIcon,
    description: "Still image workflows",
  },
  {
    id: "video",
    label: "Video",
    icon: Clapperboard,
    description: "Motion pipelines",
  },
  {
    id: "audio",
    label: "Audio",
    icon: AudioLines,
    description: "Music & sound",
  },
  {
    id: "speech",
    label: "Speech",
    icon: Mic,
    description: "Text to speech",
  },
  {
    id: "characters",
    label: "Characters",
    icon: UserSquare2,
    description: "LoRA personas",
  },
  {
    id: "datasets",
    label: "Datasets",
    icon: Database,
    description: "Training shots",
  },
  {
    id: "jobs",
    label: "LoRA Jobs",
    icon: Workflow,
    description: "Training pipeline",
  },
  {
    id: "history",
    label: "History",
    icon: HistoryIcon,
    description: "Generation log",
  },
  {
    id: "settings",
    label: "Settings",
    icon: SettingsIcon,
    description: "API keys & prefs",
  },
];

interface AppShellProps {
  active: NavId;
  onNavigate: (id: NavId) => void;
  children: ReactNode;
}

export function AppShell({ active, onNavigate, children }: AppShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="flex h-screen w-full overflow-hidden bg-neutral-950 text-neutral-100">
      {/* Left rail (desktop) */}
      <aside className="hidden lg:flex w-60 shrink-0 flex-col border-r border-white/5 bg-[#0B0B0E] px-3 py-5">
        <div className="px-2 pb-4">
          <p className="text-[10px] font-semibold uppercase tracking-[0.32em] text-blue-300/80">
            Persona Studio
          </p>
          <h1 className="mt-1 text-lg font-semibold tracking-tight text-white">
            Creation Hub
          </h1>
        </div>
        <nav className="mt-2 flex flex-1 flex-col gap-1">
          {NAV_ITEMS.map((item) => (
            <NavButton
              key={item.id}
              item={item}
              active={item.id === active}
              onClick={() => onNavigate(item.id)}
            />
          ))}
        </nav>
        <div className="mt-4 border-t border-white/5 pt-4 px-2 text-[10px] text-neutral-500">
          Backend at <code className="text-neutral-300">localhost:8000</code>
        </div>
      </aside>

      {/* Mobile top bar */}
      <div className="lg:hidden fixed top-0 inset-x-0 z-40 flex h-12 items-center justify-between border-b border-white/5 bg-neutral-950/90 px-3 backdrop-blur-xl">
        <button
          onClick={() => setMobileOpen(true)}
          className="rounded-lg border border-white/10 bg-white/5 p-2 text-neutral-300"
          aria-label="Open navigation"
        >
          <Menu className="h-4 w-4" />
        </button>
        <span className="text-sm font-semibold">
          {NAV_ITEMS.find((n) => n.id === active)?.label ?? "Studio"}
        </span>
        <span className="w-8" />
      </div>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 flex w-64 flex-col border-r border-white/10 bg-[#0B0B0E] px-3 py-5">
            <div className="flex items-center justify-between px-2 pb-4">
              <h1 className="text-base font-semibold text-white">
                Creation Hub
              </h1>
              <button
                onClick={() => setMobileOpen(false)}
                className="rounded-md border border-white/10 bg-white/5 p-1.5 text-neutral-400"
                aria-label="Close navigation"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <nav className="mt-2 flex flex-1 flex-col gap-1">
              {NAV_ITEMS.map((item) => (
                <NavButton
                  key={item.id}
                  item={item}
                  active={item.id === active}
                  onClick={() => {
                    onNavigate(item.id);
                    setMobileOpen(false);
                  }}
                />
              ))}
            </nav>
          </aside>
        </div>
      )}

      <main className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden pt-12 lg:pt-0">
        {children}
      </main>
    </div>
  );
}

function NavButton({
  item,
  active,
  onClick,
}: {
  item: {
    id: NavId;
    label: string;
    icon: typeof ImageIcon;
    description: string;
  };
  active: boolean;
  onClick: () => void;
}) {
  const Icon = item.icon;
  return (
    <button
      onClick={onClick}
      className={`group flex items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-all ${
        active
          ? "bg-white/10 text-white shadow-inner shadow-black/20"
          : "text-neutral-400 hover:bg-white/5 hover:text-white"
      }`}
    >
      <div
        className={`flex h-8 w-8 items-center justify-center rounded-lg ${
          active
            ? "bg-blue-500/20 text-blue-300"
            : "bg-white/5 text-neutral-500 group-hover:text-neutral-200"
        }`}
      >
        <Icon className="h-4 w-4" />
      </div>
      <div className="min-w-0">
        <div className="text-sm font-medium">{item.label}</div>
        <div className="text-[10px] text-neutral-500 truncate">
          {item.description}
        </div>
      </div>
    </button>
  );
}
