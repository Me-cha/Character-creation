import type { HTMLAttributes, InputHTMLAttributes } from "react";
import { Image as ImageIcon, Trash2, Upload } from "lucide-react";
import type { ReferenceImage } from "../types/studio.ts";

interface ReferenceImagesSectionProps {
  rootProps: HTMLAttributes<HTMLDivElement>;
  inputProps: InputHTMLAttributes<HTMLInputElement>;
  isDragActive: boolean;
  maxFiles: number;
  referenceImages: ReferenceImage[];
  onClear: () => void;
  onRemove: (referenceImageId: string) => void;
}

export function ReferenceImagesSection({
  rootProps,
  inputProps,
  isDragActive,
  maxFiles,
  referenceImages,
  onClear,
  onRemove,
}: ReferenceImagesSectionProps) {
  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="flex h-6 w-6 items-center justify-center rounded bg-emerald-500/10">
            <ImageIcon className="h-3.5 w-3.5 text-emerald-400" />
          </div>
          <h2 className="text-[13px] font-bold uppercase tracking-widest text-neutral-300">
            References
          </h2>
        </div>
        {referenceImages.length > 0 && (
          <button
            onClick={onClear}
            className="text-[10px] font-bold uppercase tracking-wider text-red-400 transition-colors hover:text-red-300"
          >
            Clear
          </button>
        )}
      </div>

      <div
        {...rootProps}
        className={`group relative flex cursor-pointer flex-col items-center justify-center gap-3 overflow-hidden rounded-2xl border-2 border-dashed p-6 text-center transition-all ${
          isDragActive
            ? "border-emerald-500 bg-emerald-500/5"
            : "border-white/10 bg-white/1 hover:border-emerald-500/30 hover:bg-white/2"
        }`}
      >
        <input {...inputProps} />
        <div className="rounded-full bg-white/5 p-3 transition-transform duration-300 group-hover:scale-110">
          <Upload className="h-5 w-5 text-neutral-400" />
        </div>
        <div className="space-y-1">
          <p className="text-sm font-medium text-neutral-300">
            Drop reference frames here
          </p>
          <p className="text-xs text-neutral-500">
            Supports PNG, JPG, and WEBP with up to {maxFiles} uploads.
          </p>
        </div>
      </div>

      {referenceImages.length > 0 && (
        <div className="grid grid-cols-3 gap-3">
          {referenceImages.map((referenceImage) => (
            <div
              key={referenceImage.id}
              className="group relative aspect-square overflow-hidden rounded-xl border border-white/10 bg-black"
            >
              <img
                src={referenceImage.dataUrl}
                alt={referenceImage.name}
                className="h-full w-full object-cover"
              />
              <button
                onClick={() => onRemove(referenceImage.id)}
                className="absolute right-1 top-1 rounded-md bg-black/60 p-1.5 text-white opacity-0 transition-opacity hover:bg-red-500/80 group-hover:opacity-100"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
