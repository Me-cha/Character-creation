---
name: dataset-lora-ops
description: "Use for dataset page issues, image/character-sheet/archive backfill, dataset packaging, or fal LoRA job checks. Covers disk layout, seed refresh, and validation."
argument-hint: "character, dataset path, or issue to investigate"
---

# Dataset and LoRA Operations

## When to Use

- Dataset pages are empty or missing images, character sheets, archives, or status.
- Dataset, archive, or `Lora` path conventions are changing.
- fal LoRA jobs or local seeded jobs look stale.

## Procedure

1. Read the [backend map](../../../server/llms.txt) and [backend rules](../../rules/backend.md).
2. Confirm the on-disk layout before editing:
   - `datasets/<Character>/Dataset/<trigger>_dataset/`
   - `datasets/<Character>/Dataset/character_sheet/`
   - `datasets/<Character>/zip/<trigger>_dataset.zip`
   - `datasets/<Character>/Lora/`
3. If behavior changes, update the full slice together: [dataset builder](../../../server/app/services/dataset_builder.py), [dataset router](../../../server/app/routers/datasets.py), [LoRA trainer](../../../server/app/services/lora_trainer.py), and [seed script](../../../server/scripts/seed_local.py).
4. If UI payload or display changes, also update [dataset API types](../../../creative-studio/src/api/datasets.ts) and the [dataset page](../../../creative-studio/src/features/datasets/pages/DatasetDetailPage.tsx).
5. Validate with the commands in [checks](./references/checks.md).

## Output

- Explain the resolved path or source-of-truth issue.
- Call out any required reseed or backfill step.
- Report the validation results.
