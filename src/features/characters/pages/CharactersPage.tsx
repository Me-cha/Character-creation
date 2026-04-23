import { useEffect, useState } from "react";
import { Loader2, Plus, RefreshCw, Trash2 } from "lucide-react";
import {
  charactersApi,
  type CharacterInput,
  type CharacterRecord,
} from "../../../api/characters.ts";

export function CharactersPage({
  onOpenDataset,
}: {
  onOpenDataset: (characterId: string) => void;
}) {
  const [list, setList] = useState<CharacterRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState<CharacterInput>({
    name: "",
    triggerWord: "",
    concept: "",
    visualStyle: "",
    targetAspectRatio: "3:4",
    preferredBaseModel: "fal-ai/flux-lora-fast-training",
    loraKind: "image",
  });
  const [error, setError] = useState<string | null>(null);

  const refresh = async () => {
    setLoading(true);
    try {
      setList(await charactersApi.list());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refresh();
  }, []);

  const submit = async () => {
    if (!form.name.trim() || !form.triggerWord.trim()) {
      setError("Name and trigger word are required.");
      return;
    }
    setCreating(true);
    setError(null);
    try {
      await charactersApi.create(form);
      setForm({
        ...form,
        name: "",
        triggerWord: "",
        concept: "",
        visualStyle: "",
      });
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto">
      <header className="flex items-center justify-between border-b border-white/5 px-6 py-4">
        <div>
          <h2 className="text-lg font-semibold">Characters</h2>
          <p className="text-xs text-neutral-500">
            Personas trained into image or video LoRAs.
          </p>
        </div>
        <button
          onClick={refresh}
          className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-neutral-300 hover:bg-white/10"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
          />{" "}
          Refresh
        </button>
      </header>

      <div className="grid grid-cols-1 gap-6 p-6 xl:grid-cols-[360px_1fr]">
        <section className="space-y-3 rounded-2xl border border-white/5 bg-white/[0.02] p-4">
          <div className="flex items-center gap-2">
            <Plus className="h-4 w-4 text-blue-300" />
            <h3 className="text-sm font-semibold">New Character</h3>
          </div>
          <Field label="Name">
            <input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full rounded-lg bg-black/30 px-3 py-2 text-sm outline-none focus:bg-black/40"
            />
          </Field>
          <Field label="Trigger word">
            <input
              value={form.triggerWord}
              onChange={(e) =>
                setForm({ ...form, triggerWord: e.target.value })
              }
              placeholder="e.g. myra_v1"
              className="w-full rounded-lg bg-black/30 px-3 py-2 text-sm outline-none focus:bg-black/40"
            />
          </Field>
          <Field label="Concept">
            <textarea
              rows={2}
              value={form.concept}
              onChange={(e) => setForm({ ...form, concept: e.target.value })}
              className="w-full rounded-lg bg-black/30 px-3 py-2 text-sm outline-none focus:bg-black/40"
            />
          </Field>
          <Field label="Visual style">
            <textarea
              rows={2}
              value={form.visualStyle}
              onChange={(e) =>
                setForm({ ...form, visualStyle: e.target.value })
              }
              className="w-full rounded-lg bg-black/30 px-3 py-2 text-sm outline-none focus:bg-black/40"
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="LoRA kind">
              <select
                value={form.loraKind}
                onChange={(e) =>
                  setForm({
                    ...form,
                    loraKind: e.target.value as "image" | "video",
                  })
                }
                className="w-full rounded-lg bg-black/30 px-3 py-2 text-sm outline-none"
              >
                <option value="image">Image</option>
                <option value="video">Video</option>
              </select>
            </Field>
            <Field label="Aspect ratio">
              <input
                value={form.targetAspectRatio ?? ""}
                onChange={(e) =>
                  setForm({ ...form, targetAspectRatio: e.target.value })
                }
                className="w-full rounded-lg bg-black/30 px-3 py-2 text-sm outline-none focus:bg-black/40"
              />
            </Field>
          </div>
          {error && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
              {error}
            </div>
          )}
          <button
            onClick={submit}
            disabled={creating}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-500 disabled:opacity-60"
          >
            {creating ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Plus className="h-4 w-4" />
            )}{" "}
            Create
          </button>
        </section>

        <section>
          <h3 className="mb-3 text-sm font-semibold text-neutral-300">
            Existing ({list.length})
          </h3>
          {list.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/10 p-8 text-center text-sm text-neutral-500">
              No characters yet. Create one on the left.
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {list.map((c) => (
                <article
                  key={c.id}
                  className="group flex flex-col gap-2 rounded-2xl border border-white/5 bg-white/[0.02] p-4 hover:border-white/15"
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="text-sm font-semibold">
                        {c.input.name}
                      </div>
                      <div className="text-[11px] text-neutral-500">
                        {c.input.loraKind ?? "image"} ·{" "}
                        {c.datasetPlan.shots.length} shots
                      </div>
                    </div>
                    <button
                      onClick={async () => {
                        if (confirm(`Delete ${c.input.name}?`)) {
                          await charactersApi.remove(c.id);
                          refresh();
                        }
                      }}
                      className="rounded-md border border-white/5 bg-white/5 p-1.5 text-neutral-500 hover:text-red-400"
                      aria-label="Delete"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <code className="text-[11px] text-blue-300/80">
                    {c.input.triggerWord}
                  </code>
                  <p className="line-clamp-2 text-xs text-neutral-400">
                    {c.input.concept}
                  </p>
                  <button
                    onClick={() => onOpenDataset(c.id)}
                    className="mt-auto rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-neutral-200 hover:bg-white/10"
                  >
                    Open dataset →
                  </button>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block space-y-1">
      <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
        {label}
      </span>
      {children}
    </label>
  );
}
