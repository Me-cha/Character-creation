import { useMutation } from "@tanstack/react-query";
import type { GenerateImageRequest } from "../../../types/imageGeneration.ts";
import {
  studioGenerationService,
  type StudioGenerationOutcome,
} from "../services/studioGenerationService.ts";

export function useGenerateImageMutation() {
  return useMutation<StudioGenerationOutcome, Error, GenerateImageRequest>({
    mutationKey: ["studio", "generate-image"],
    mutationFn: (request) => studioGenerationService.generate(request),
  });
}
