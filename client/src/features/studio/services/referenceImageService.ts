import type { ReferenceImage } from "../types/studio.ts";
import { StudioValidationError } from "./errors/studioErrors.ts";

function createReferenceImageId(file: File): string {
  return `${file.name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function readFileAsDataUrl(file: File): Promise<ReferenceImage> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      if (typeof reader.result !== "string") {
        reject(
          new StudioValidationError(`Failed to read ${file.name} as an image.`),
        );
        return;
      }

      resolve({
        id: createReferenceImageId(file),
        name: file.name,
        dataUrl: reader.result,
      });
    };

    reader.onerror = () => {
      reject(new StudioValidationError(`Failed to read ${file.name}.`));
    };

    reader.readAsDataURL(file);
  });
}

export async function createReferenceImages(
  files: File[],
): Promise<ReferenceImage[]> {
  return Promise.all(files.map(readFileAsDataUrl));
}
