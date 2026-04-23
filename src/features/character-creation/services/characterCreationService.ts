import type { LlmProviderId } from "../../../types/llmProvider.ts";
import {
  promptEnhancementService,
  type PromptEnhancementResult,
} from "../../prompt-generation/services/promptEnhancementService.ts";

type DatasetShotCategory =
  | "hero"
  | "portrait"
  | "waist-up"
  | "full-body"
  | "expression"
  | "motion"
  | "detail"
  | "environment";

interface DatasetShotBlueprint {
  id: string;
  category: DatasetShotCategory;
  label: string;
  framing: string;
  intent: string;
}

const DATASET_SHOT_BLUEPRINTS: DatasetShotBlueprint[] = [
  {
    id: "hero-front",
    category: "hero",
    label: "Hero Front",
    framing: "clean front-facing half-body hero frame",
    intent: "establish the signature identity, styling, and proportions",
  },
  {
    id: "portrait-soft",
    category: "portrait",
    label: "Portrait Soft Light",
    framing: "tight portrait with flattering soft light",
    intent: "capture facial structure, skin detail, and eye shape",
  },
  {
    id: "portrait-profile",
    category: "portrait",
    label: "Three-Quarter Profile",
    framing: "three-quarter profile portrait",
    intent: "capture profile silhouette and nose, jaw, and hairline continuity",
  },
  {
    id: "waist-up-neutral",
    category: "waist-up",
    label: "Waist-Up Neutral",
    framing: "waist-up editorial frame",
    intent: "lock in torso proportions, posture, and wardrobe fit",
  },
  {
    id: "full-body-front",
    category: "full-body",
    label: "Full Body Front",
    framing: "full-body standing frame",
    intent: "capture whole-body proportions and silhouette",
  },
  {
    id: "full-body-turn",
    category: "full-body",
    label: "Full Body Turn",
    framing: "full-body walking or turning frame",
    intent: "capture movement posture and garment behavior",
  },
  {
    id: "expression-smile",
    category: "expression",
    label: "Expression Smile",
    framing: "portrait with a natural smile",
    intent: "capture a positive expression without losing identity consistency",
  },
  {
    id: "expression-serious",
    category: "expression",
    label: "Expression Serious",
    framing: "portrait with composed serious energy",
    intent: "capture neutral or serious expression range for training variety",
  },
  {
    id: "motion-candid",
    category: "motion",
    label: "Candid Motion",
    framing: "mid-motion candid frame",
    intent: "capture believable motion blur boundaries and anatomy",
  },
  {
    id: "detail-hands",
    category: "detail",
    label: "Hands and Accessories",
    framing: "detail crop showing hands and accessories",
    intent: "teach accessory details and hand consistency",
  },
  {
    id: "detail-hair",
    category: "detail",
    label: "Hair Detail",
    framing: "close crop focused on hair texture and hairline",
    intent: "teach hair shape, texture, and signature styling",
  },
  {
    id: "environment-signature",
    category: "environment",
    label: "Signature Environment",
    framing: "hero frame in a signature environment",
    intent: "tie the character identity to a repeatable environment and mood",
  },
];

export interface CharacterCreationRequest {
  characterName: string;
  concept: string;
  visualStyle: string;
  triggerWord: string;
  referenceImageCount?: number;
  targetAspectRatio?: string;
  mustInclude?: string[];
  avoid?: string[];
  preferredBaseModel?: string;
}

export interface CharacterDatasetShot {
  id: string;
  category: DatasetShotCategory;
  label: string;
  basePrompt: string;
  framing: string;
  intent: string;
}

export interface CharacterDatasetPlan {
  characterName: string;
  triggerWord: string;
  targetAspectRatio: string;
  shots: CharacterDatasetShot[];
}

export interface CharacterDatasetPrompt {
  id: string;
  label: string;
  prompt: string;
  sourcePrompt: string;
  enhancement?: PromptEnhancementResult;
}

export interface CharacterTrainingPlan {
  baseModel: string;
  triggerWord: string;
  captionStrategy: string;
  recommendedRepeats: number;
  recommendedResolution: string;
  notes: string[];
}

export interface CharacterDatasetPromptOptions {
  apiKey?: string;
  llmProviderId?: LlmProviderId;
  llmModelId?: string;
}

function sanitizeTriggerWord(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function buildShotPrompt(
  request: CharacterCreationRequest,
  blueprint: DatasetShotBlueprint,
  targetAspectRatio: string,
): string {
  const mustInclude = request.mustInclude?.filter(Boolean).join(", ");
  const avoid = request.avoid?.filter(Boolean).join(", ");

  return [
    `${request.characterName}, trigger token ${sanitizeTriggerWord(request.triggerWord)}, ${request.concept}.`,
    `Visual style: ${request.visualStyle}.`,
    `Shot goal: ${blueprint.intent}.`,
    `Framing: ${blueprint.framing}.`,
    `Target aspect ratio: ${targetAspectRatio}.`,
    mustInclude ? `Must include: ${mustInclude}.` : "",
    avoid ? `Avoid: ${avoid}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

export class CharacterCreationService {
  buildDatasetPlan(request: CharacterCreationRequest): CharacterDatasetPlan {
    const targetAspectRatio = request.targetAspectRatio?.trim() || "3:4";
    const triggerWord = sanitizeTriggerWord(request.triggerWord);
    const shots = DATASET_SHOT_BLUEPRINTS.map((blueprint) => ({
      id: blueprint.id,
      category: blueprint.category,
      label: blueprint.label,
      framing: blueprint.framing,
      intent: blueprint.intent,
      basePrompt: buildShotPrompt(request, blueprint, targetAspectRatio),
    }));

    return {
      characterName: request.characterName.trim(),
      triggerWord,
      targetAspectRatio,
      shots,
    };
  }

  buildTrainingPlan(request: CharacterCreationRequest): CharacterTrainingPlan {
    const triggerWord = sanitizeTriggerWord(request.triggerWord);
    const datasetImageCount = DATASET_SHOT_BLUEPRINTS.length;
    const recommendedRepeats = datasetImageCount >= 12 ? 12 : 16;

    return {
      baseModel:
        request.preferredBaseModel?.trim() || "fal-ai/flux-kontext-lora",
      triggerWord,
      captionStrategy: `Prefix every caption with ${triggerWord}, then describe wardrobe, pose, camera framing, lighting, and environment precisely.`,
      recommendedRepeats,
      recommendedResolution:
        "1024x1024 or 1024x1536 depending on dominant framing",
      notes: [
        "Keep identity-critical shots clean before adding stylized environments.",
        "Include a balanced spread of close, medium, and full-body framing.",
        "Avoid duplicate outfits or backgrounds dominating the dataset.",
        "Use the same trigger word consistently across captions and inference prompts.",
      ],
    };
  }

  async generateDatasetPrompts(
    request: CharacterCreationRequest,
    options: CharacterDatasetPromptOptions = {},
  ): Promise<CharacterDatasetPrompt[]> {
    const plan = this.buildDatasetPlan(request);

    return Promise.all(
      plan.shots.map(async (shot) => {
        const enhancement = await promptEnhancementService.enhancePrompt({
          prompt: shot.basePrompt,
          generationType: "text-to-image",
          parameters: {
            aspectRatio: plan.targetAspectRatio,
          },
          referenceImageCount: request.referenceImageCount ?? 0,
          targetProviderId: "dataset-creation",
          targetModelId: this.buildTrainingPlan(request).baseModel,
          llmProviderId: options.llmProviderId,
          llmModelId: options.llmModelId,
          apiKey: options.apiKey,
          useCase: "character-dataset-prompts",
        });

        return {
          id: shot.id,
          label: shot.label,
          prompt: enhancement.prompt,
          sourcePrompt: shot.basePrompt,
          enhancement,
        };
      }),
    );
  }
}

export const characterCreationService = new CharacterCreationService();
