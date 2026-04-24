# Dataset and LoRA Checks

## Disk layout

- `datasets/<Character>/Dataset/<trigger>_dataset/`
- `datasets/<Character>/Dataset/character_sheet/`
- `datasets/<Character>/zip/<trigger>_dataset.zip`
- `datasets/<Character>/Lora/`

## Validation commands

- Backend compile: `cd server && python3 -m py_compile app/services/dataset_builder.py app/routers/datasets.py app/services/lora_trainer.py scripts/seed_local.py`
- Frontend build when dataset UI changes: `cd creative-studio && npm run build`
- Refresh seeded local state if needed: `cd server && python3 -m scripts.seed_local`

## Data checks

- Confirm the latest dataset record has `zipPath`, `characterSheetUrl`, and shot `imageUrl` values.
- Confirm LoRA artifacts are referenced from `datasets/<Character>/Lora/`, not a root `lora_jobs/` folder.
