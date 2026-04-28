import { useEffect, useMemo, useRef, useState } from "react";
import { Link2, Plus, Trash2 } from "lucide-react";
import type {
  ModelParameterDefinition,
  ParameterValue,
} from "../../../types/imageGeneration.ts";

interface LoraListFieldProps {
  definition: ModelParameterDefinition;
  value: ParameterValue;
  onChange: (value: ParameterValue) => void;
}

interface LoraDraft {
  id: string;
  path: string;
  scale: string;
}

function createDraftId() {
  return `lora-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function createLoraDraft(path = "", scale = "1"): LoraDraft {
  return {
    id: createDraftId(),
    path,
    scale,
  };
}

function parseLoraDrafts(value: ParameterValue): {
  drafts: LoraDraft[];
  parseError: string | null;
} {
  if (typeof value !== "string" || !value.trim()) {
    return {
      drafts: [],
      parseError: null,
    };
  }

  try {
    const parsed = JSON.parse(value) as unknown;

    if (!Array.isArray(parsed)) {
      return {
        drafts: [],
        parseError: "Saved LoRA data is not a valid array.",
      };
    }

    const drafts = parsed.map((entry) => {
      if (typeof entry === "string") {
        return createLoraDraft(entry, "1");
      }

      if (typeof entry !== "object" || entry === null) {
        return createLoraDraft();
      }

      const record = entry as Record<string, unknown>;
      const path =
        typeof record.path === "string"
          ? record.path
          : typeof record.url === "string"
            ? record.url
            : "";
      const scale =
        typeof record.scale === "number"
          ? String(record.scale)
          : typeof record.scale === "string"
            ? record.scale
            : "1";

      return createLoraDraft(path, scale);
    });

    return {
      drafts,
      parseError: null,
    };
  } catch {
    return {
      drafts: [],
      parseError: "Saved LoRA data is invalid JSON.",
    };
  }
}

function serializeLoraDrafts(drafts: LoraDraft[]): string {
  const normalized = drafts
    .filter((draft) => draft.path.trim())
    .map((draft) => {
      const parsedScale = Number(draft.scale);

      return {
        path: draft.path.trim(),
        ...(draft.scale.trim() && Number.isFinite(parsedScale)
          ? { scale: parsedScale }
          : {}),
      };
    });

  return normalized.length > 0 ? JSON.stringify(normalized, null, 2) : "";
}

export function LoraListField({
  definition,
  value,
  onChange,
}: LoraListFieldProps) {
  const serializedValue = typeof value === "string" ? value : "";
  const parsedValue = useMemo(() => parseLoraDrafts(value), [value]);
  const [drafts, setDrafts] = useState<LoraDraft[]>(parsedValue.drafts);
  const lastCommittedValueRef = useRef(serializedValue);

  useEffect(() => {
    if (serializedValue === lastCommittedValueRef.current) {
      return;
    }

    setDrafts(parsedValue.drafts);
    lastCommittedValueRef.current = serializedValue;
  }, [parsedValue.drafts, serializedValue]);

  const commitDrafts = (nextDrafts: LoraDraft[]) => {
    const nextValue = serializeLoraDrafts(nextDrafts);
    lastCommittedValueRef.current = nextValue;
    setDrafts(nextDrafts);
    onChange(nextValue);
  };

  const hasIncompleteEntries = drafts.some(
    (draft) =>
      !draft.path.trim() ||
      (draft.scale.trim() && !Number.isFinite(Number(draft.scale))),
  );

  return (
    <div className="space-y-3 rounded-xl border border-white/5 bg-white/2 p-4 transition-colors focus-within:border-white/10 focus-within:bg-white/4">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <label className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
            {definition.label}
          </label>
          <p className="text-[11px] leading-relaxed text-neutral-500">
            Add one or more LoRA URLs with an optional scale value.
          </p>
        </div>
        <button
          onClick={() => commitDrafts([...drafts, createLoraDraft()])}
          className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/20 bg-blue-500/10 px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-blue-300 transition-colors hover:border-blue-400/30 hover:bg-blue-500/15 hover:text-blue-200"
        >
          <Plus className="h-3.5 w-3.5" />
          Add LoRA
        </button>
      </div>

      {parsedValue.parseError && (
        <div className="rounded-lg border border-amber-500/20 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
          <p>{parsedValue.parseError}</p>
          <button
            onClick={() => {
              lastCommittedValueRef.current = "";
              setDrafts([]);
              onChange("");
            }}
            className="mt-2 font-semibold uppercase tracking-wide text-amber-100 transition-colors hover:text-white"
          >
            Reset LoRAs
          </button>
        </div>
      )}

      {drafts.length > 0 ? (
        <div className="space-y-3">
          {drafts.map((draft, index) => (
            <div
              key={draft.id}
              className="space-y-3 rounded-lg border border-white/10 bg-neutral-950/50 p-3"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wide text-neutral-500">
                  <Link2 className="h-3.5 w-3.5 text-blue-400" />
                  LoRA {index + 1}
                </div>
                <button
                  onClick={() =>
                    commitDrafts(drafts.filter((item) => item.id !== draft.id))
                  }
                  className="rounded-md p-1 text-neutral-500 transition-colors hover:bg-red-500/10 hover:text-red-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_120px]">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">
                    URL
                  </label>
                  <input
                    type="url"
                    value={draft.path}
                    onChange={(event) =>
                      commitDrafts(
                        drafts.map((item) =>
                          item.id === draft.id
                            ? { ...item, path: event.target.value }
                            : item,
                        ),
                      )
                    }
                    placeholder="https://.../character-lora.safetensors"
                    className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2.5 text-sm text-neutral-200 outline-none transition-all placeholder:text-neutral-600 focus:border-blue-500/50 focus:ring-1 focus:ring-blue-500/50"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">
                    Scale
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.1"
                    value={draft.scale}
                    onChange={(event) =>
                      commitDrafts(
                        drafts.map((item) =>
                          item.id === draft.id
                            ? { ...item, scale: event.target.value }
                            : item,
                        ),
                      )
                    }
                    placeholder="1"
                    className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2.5 text-sm text-neutral-200 outline-none transition-all placeholder:text-neutral-600 focus:border-blue-500/50 focus:ring-1 focus:ring-blue-500/50"
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-lg border border-dashed border-white/10 bg-neutral-950/40 px-3 py-4 text-sm text-neutral-500">
          No LoRAs added yet.
        </div>
      )}

      {hasIncompleteEntries && (
        <p className="text-[11px] leading-relaxed text-amber-300/90">
          Fill in every added LoRA URL before generating. Scale is optional and
          defaults to the provider behavior when left empty.
        </p>
      )}
    </div>
  );
}
