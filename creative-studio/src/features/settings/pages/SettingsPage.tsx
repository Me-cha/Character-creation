import { Key, Trash2 } from "lucide-react";
import {
  mediaProviderCatalog,
  llmProviderCatalog,
} from "../../../config/providers/index.ts";
import { useApiKeysStore } from "../store/apiKeysStore.ts";

interface KeyRow {
  id: string;
  label: string;
  docsUrl?: string;
  usedFor: string;
}

const LLM_USE_CASE_LABELS: Record<string, string> = {
  "prompt-enhancement": "prompt enhancement",
  "character-dataset-prompts": "dataset prompts",
  "character-training-plan": "training plan",
  "post-creation-plan": "post creation",
};

function buildKeyRows(): KeyRow[] {
  const rows = new Map<string, KeyRow>();
  const add = (
    id: string,
    label: string,
    usedFor: string,
    docsUrl?: string,
  ) => {
    const existing = rows.get(id);
    if (existing) {
      existing.usedFor += `, ${usedFor}`;
    } else {
      rows.set(id, { id, label, docsUrl, usedFor });
    }
  };
  for (const provider of mediaProviderCatalog.providers) {
    const hasImage = provider.models.some((m) =>
      m.supportsGenerationTypes.some((t) => t.includes("image")),
    );
    const hasVideo = provider.models.some((m) =>
      m.supportsGenerationTypes.some((t) => t.includes("video")),
    );
    const usedFor = [hasImage && "image", hasVideo && "video"]
      .filter(Boolean)
      .join(" + ");
    add(
      provider.id,
      provider.label,
      usedFor || "media",
      provider.apiKey.docsUrl,
    );
  }
  for (const provider of llmProviderCatalog.providers) {
    const llmUseCases = new Set(
      provider.models.flatMap((model) => model.supportsUseCases),
    );
    add(
      provider.id,
      provider.label,
      [...llmUseCases]
        .map((useCase) => LLM_USE_CASE_LABELS[useCase] ?? useCase)
        .join(", "),
      provider.apiKey.docsUrl,
    );
  }
  return [...rows.values()];
}

const KEY_ROWS = buildKeyRows();

export function SettingsPage() {
  const keys = useApiKeysStore((s) => s.keys);
  const setKey = useApiKeysStore((s) => s.setKey);
  const clearKey = useApiKeysStore((s) => s.clearKey);

  return (
    <div className="h-full overflow-y-auto bg-neutral-950 text-neutral-100">
      <div className="mx-auto max-w-3xl px-6 py-10">
        <header className="mb-8 flex items-start gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-500/10">
            <Key className="h-5 w-5 text-blue-400" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
            <p className="mt-1 text-sm text-neutral-400">
              Optional per-provider API keys. When set, requests use your key
              instead of the server's environment value. Stored in your
              browser&apos;s localStorage only.
            </p>
          </div>
        </header>

        <section className="space-y-3">
          {KEY_ROWS.map((row) => {
            const current = keys[row.id] ?? "";
            return (
              <div
                key={row.id}
                className="rounded-2xl border border-white/5 bg-white/2 p-4"
              >
                <div className="mb-2 flex items-center justify-between">
                  <div>
                    <div className="text-sm font-semibold">{row.label}</div>
                    <div className="text-[11px] uppercase tracking-wider text-neutral-500">
                      {row.usedFor}
                    </div>
                  </div>
                  {row.docsUrl && (
                    <a
                      href={row.docsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] font-semibold uppercase tracking-wider text-blue-400 hover:text-blue-300"
                    >
                      Get key →
                    </a>
                  )}
                </div>
                <div className="relative">
                  <input
                    type="password"
                    value={current}
                    onChange={(event) => setKey(row.id, event.target.value)}
                    placeholder="Leave empty to use server default"
                    autoComplete="off"
                    spellCheck={false}
                    className="w-full rounded-xl border border-white/5 bg-black/40 px-3 py-2.5 pr-16 text-sm text-neutral-200 outline-none transition-colors focus:border-blue-500/60"
                  />
                  {current.trim() && (
                    <button
                      type="button"
                      onClick={() => clearKey(row.id)}
                      className="absolute right-2 top-1/2 inline-flex -translate-y-1/2 items-center gap-1 rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-neutral-400 hover:border-red-500/30 hover:bg-red-500/10 hover:text-red-300"
                    >
                      <Trash2 className="h-3 w-3" />
                      Clear
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </section>

        <p className="mt-8 text-[11px] text-neutral-500">
          Note: the backend reads keys from its environment (see server README)
          and uses any override you set here only for that specific request.
        </p>
      </div>
    </div>
  );
}
