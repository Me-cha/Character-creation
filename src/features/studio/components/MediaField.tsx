import { Link as LinkIcon, Trash2, Upload, X } from "lucide-react";
import { useId, useRef } from "react";
import type {
  MediaParameterKind,
  ModelParameterDefinition,
} from "../../../types/imageGeneration.ts";

const DEFAULT_ACCEPT: Record<MediaParameterKind, string> = {
  image: "image/png,image/jpeg,image/webp",
  audio: "audio/mpeg,audio/wav,audio/x-wav,audio/mp3",
  video: "video/mp4,video/quicktime",
};

function resolveAccept(definition: ModelParameterDefinition): string {
  if (definition.accept) return definition.accept;
  const kind = definition.mediaKind ?? "image";
  return DEFAULT_ACCEPT[kind] ?? "";
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error(`Failed to read ${file.name}`));
    };
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

function isDataUrl(value: string): boolean {
  return value.startsWith("data:");
}

function summarize(value: string, index?: number): string {
  if (!value) return "";
  if (isDataUrl(value)) {
    const mime = value.slice(5, value.indexOf(";")) || "file";
    const label = `Uploaded ${mime}`;
    return typeof index === "number" ? `${index + 1}. ${label}` : label;
  }
  const trimmed = value.length > 64 ? `${value.slice(0, 61)}…` : value;
  return typeof index === "number" ? `${index + 1}. ${trimmed}` : trimmed;
}

interface MediaFieldProps {
  definition: ModelParameterDefinition;
  value: string;
  onChange: (value: string) => void;
}

export function MediaField({ definition, value, onChange }: MediaFieldProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const id = useId();
  const accept = resolveAccept(definition);

  const handleSelect = async (file: File | null | undefined) => {
    if (!file) return;
    const dataUrl = await readFileAsDataUrl(file);
    onChange(dataUrl);
  };

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <LinkIcon className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-500" />
          <input
            type="text"
            value={value && !isDataUrl(value) ? value : ""}
            placeholder={definition.placeholder ?? "https://..."}
            onChange={(event) => onChange(event.target.value)}
            className="w-full rounded-lg border border-white/10 bg-neutral-950/50 py-2.5 pl-9 pr-3 text-sm text-neutral-200 outline-none transition-all hover:bg-neutral-900 focus:border-blue-500/50 focus:ring-1 focus:ring-blue-500/50"
          />
        </div>
        <label
          htmlFor={id}
          className="flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-white/10 bg-neutral-950/50 px-3 py-2.5 text-xs font-medium text-neutral-300 transition-colors hover:bg-neutral-900 hover:text-white"
        >
          <Upload className="h-3.5 w-3.5" />
          Upload
        </label>
        <input
          ref={inputRef}
          id={id}
          type="file"
          accept={accept}
          className="hidden"
          onChange={(event) => {
            void handleSelect(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
      </div>
      {value && isDataUrl(value) && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-white/5 bg-white/2 px-3 py-2 text-[11px] text-neutral-400">
          <span className="truncate">{summarize(value)}</span>
          <button
            type="button"
            onClick={() => onChange("")}
            className="shrink-0 rounded p-1 text-neutral-500 transition-colors hover:bg-red-500/10 hover:text-red-300"
            aria-label="Remove uploaded file"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}
    </div>
  );
}

interface MediaListFieldProps {
  definition: ModelParameterDefinition;
  value: string[];
  onChange: (value: string[]) => void;
}

export function MediaListField({
  definition,
  value,
  onChange,
}: MediaListFieldProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const id = useId();
  const accept = resolveAccept(definition);
  const max = definition.maxItems;
  const atLimit = typeof max === "number" && value.length >= max;

  const addUrlFromInput = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    if (atLimit) return;
    onChange([...value, trimmed]);
  };

  const handleSelect = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const remaining =
      typeof max === "number" ? Math.max(0, max - value.length) : files.length;
    const slice = Array.from(files).slice(0, remaining);
    const dataUrls = await Promise.all(slice.map(readFileAsDataUrl));
    onChange([...value, ...dataUrls]);
  };

  const removeAt = (index: number) => {
    onChange(value.filter((_, i) => i !== index));
  };

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <LinkIcon className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-500" />
          <input
            type="text"
            placeholder={definition.placeholder ?? "https://... (Enter to add)"}
            disabled={atLimit}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              const target = event.currentTarget;
              addUrlFromInput(target.value);
              target.value = "";
            }}
            className="w-full rounded-lg border border-white/10 bg-neutral-950/50 py-2.5 pl-9 pr-3 text-sm text-neutral-200 outline-none transition-all hover:bg-neutral-900 focus:border-blue-500/50 focus:ring-1 focus:ring-blue-500/50 disabled:cursor-not-allowed disabled:opacity-50"
          />
        </div>
        <label
          htmlFor={id}
          className={`flex shrink-0 items-center gap-1.5 rounded-lg border border-white/10 bg-neutral-950/50 px-3 py-2.5 text-xs font-medium text-neutral-300 transition-colors ${
            atLimit
              ? "cursor-not-allowed opacity-50"
              : "cursor-pointer hover:bg-neutral-900 hover:text-white"
          }`}
        >
          <Upload className="h-3.5 w-3.5" />
          Upload
        </label>
        <input
          ref={inputRef}
          id={id}
          type="file"
          accept={accept}
          multiple
          disabled={atLimit}
          className="hidden"
          onChange={(event) => {
            void handleSelect(event.target.files);
            event.target.value = "";
          }}
        />
      </div>
      {value.length > 0 && (
        <ul className="space-y-1.5">
          {value.map((item, index) => (
            <li
              key={`${index}-${item.slice(0, 16)}`}
              className="flex items-center justify-between gap-2 rounded-lg border border-white/5 bg-white/2 px-3 py-2 text-[11px] text-neutral-400"
            >
              <span className="truncate">{summarize(item, index)}</span>
              <button
                type="button"
                onClick={() => removeAt(index)}
                className="shrink-0 rounded p-1 text-neutral-500 transition-colors hover:bg-red-500/10 hover:text-red-300"
                aria-label={`Remove item ${index + 1}`}
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {typeof max === "number" && (
        <p className="text-[10px] text-neutral-500">
          {value.length} / {max} items
        </p>
      )}
    </div>
  );
}
