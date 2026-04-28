import { Info, Settings2 } from "lucide-react";
import { useState } from "react";
import type {
  ModelParameterDefinition,
  ParameterValue,
} from "../../../types/imageGeneration.ts";
import { MediaField, MediaListField } from "./MediaField.tsx";

interface ParameterFieldProps {
  definition: ModelParameterDefinition;
  value: ParameterValue;
  onChange: (value: ParameterValue) => void;
}

export function ParameterField({
  definition,
  value,
  onChange,
}: ParameterFieldProps) {
  const [open, setOpen] = useState(false);
  const isNumber = definition.type === "number";
  const hasRange =
    isNumber &&
    typeof definition.min === "number" &&
    typeof definition.max === "number";
  const hasHelp = Boolean(definition.description);

  return (
    <div className="space-y-3 rounded-xl border border-white/5 bg-white/2 p-4 transition-colors focus-within:border-white/10 focus-within:bg-white/4">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-1.5">
          <label className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
            {definition.label}
          </label>
          {hasHelp && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpen((v) => !v)}
                onBlur={() => setOpen(false)}
                aria-label={`About ${definition.label}`}
                className={`flex h-4 w-4 items-center justify-center rounded-full transition-colors ${
                  open
                    ? "bg-blue-500/20 text-blue-300"
                    : "text-neutral-500 hover:text-neutral-200"
                }`}
              >
                <Info className="h-3 w-3" />
              </button>
              {open && (
                <div className="absolute left-0 top-5 z-30 w-64 rounded-lg border border-white/10 bg-neutral-900/95 p-3 text-[11px] leading-relaxed text-neutral-300 shadow-lg shadow-black/50 backdrop-blur-md">
                  {definition.description}
                </div>
              )}
            </div>
          )}
        </div>
        {hasRange && (
          <span className="text-[10px] font-medium text-neutral-500 tabular-nums">
            {String(value)}
          </span>
        )}
      </div>

      <div className="pt-1">
        {definition.type === "select" && (
          <div className="relative">
            <select
              value={typeof value === "string" ? value : String(value ?? "")}
              onChange={(event) => onChange(event.target.value)}
              className="w-full appearance-none rounded-lg border border-white/10 bg-neutral-950/50 px-3 py-2.5 text-sm text-neutral-200 outline-none transition-all hover:bg-neutral-900 focus:border-blue-500/50 focus:ring-1 focus:ring-blue-500/50"
            >
              {definition.options?.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <div className="pointer-events-none absolute inset-y-0 right-3 flex items-center">
              <Settings2 className="h-3.5 w-3.5 text-neutral-500" />
            </div>
          </div>
        )}

        {definition.type === "number" && (
          <div className="flex flex-col gap-3">
            {hasRange ? (
              <input
                type="range"
                value={
                  typeof value === "number" || typeof value === "string"
                    ? value
                    : ""
                }
                min={definition.min}
                max={definition.max}
                step={definition.step}
                onChange={(event) => onChange(Number(event.target.value))}
                className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/10 accent-blue-500 outline-none"
              />
            ) : null}
            <input
              type="number"
              value={
                typeof value === "number" || typeof value === "string"
                  ? value
                  : ""
              }
              min={definition.min}
              max={definition.max}
              step={definition.step}
              onChange={(event) =>
                onChange(
                  event.target.value === "" ? "" : Number(event.target.value),
                )
              }
              className="w-full rounded-lg border border-white/10 bg-neutral-950/50 px-3 py-2.5 text-sm text-neutral-200 outline-none transition-all hover:bg-neutral-900 focus:border-blue-500/50 focus:ring-1 focus:ring-blue-500/50"
              placeholder={definition.placeholder}
            />
          </div>
        )}

        {definition.type === "text" &&
          (definition.multiline ? (
            <textarea
              value={typeof value === "string" ? value : String(value ?? "")}
              placeholder={definition.placeholder}
              rows={definition.rows ?? 4}
              onChange={(event) => onChange(event.target.value)}
              className="w-full resize-y rounded-lg border border-white/10 bg-neutral-950/50 px-3 py-2.5 font-mono text-sm text-neutral-200 outline-none transition-all hover:bg-neutral-900 focus:border-blue-500/50 focus:ring-1 focus:ring-blue-500/50"
            />
          ) : (
            <input
              type="text"
              value={typeof value === "string" ? value : String(value ?? "")}
              placeholder={definition.placeholder}
              onChange={(event) => onChange(event.target.value)}
              className="w-full rounded-lg border border-white/10 bg-neutral-950/50 px-3 py-2.5 text-sm text-neutral-200 outline-none transition-all hover:bg-neutral-900 focus:border-blue-500/50 focus:ring-1 focus:ring-blue-500/50"
            />
          ))}

        {definition.type === "boolean" && (
          <label className="flex cursor-pointer items-center justify-between rounded-lg border border-white/10 bg-neutral-950/50 px-3 py-3 transition-colors hover:bg-neutral-900">
            <span className="text-sm font-medium text-neutral-300">
              {value === true ? "Enabled" : "Disabled"}
            </span>
            <div className="relative inline-flex cursor-pointer items-center">
              <input
                type="checkbox"
                checked={value === true}
                onChange={(event) => onChange(event.target.checked)}
                className="peer sr-only"
              />
              <div className="peer h-5 w-9 rounded-full bg-white/10 after:absolute after:start-[2px] after:top-[2px] after:h-4 after:w-4 after:rounded-full after:border after:border-neutral-300 after:bg-white after:transition-all after:content-[''] peer-checked:bg-blue-500 peer-checked:after:translate-x-full peer-checked:after:border-white peer-focus:outline-none focus-within:ring-2 focus-within:ring-blue-500/50"></div>
            </div>
          </label>
        )}

        {definition.type === "media" && (
          <MediaField
            definition={definition}
            value={typeof value === "string" ? value : ""}
            onChange={onChange}
          />
        )}

        {definition.type === "media-list" && (
          <MediaListField
            definition={definition}
            value={Array.isArray(value) ? value : []}
            onChange={onChange}
          />
        )}
      </div>
    </div>
  );
}
