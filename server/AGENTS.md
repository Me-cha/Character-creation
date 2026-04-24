# Backend Area Guide

## Scope

- Applies to everything under `server/`.
- Backend owns provider credentials, Mongo persistence, generation orchestration, dataset backfill, packaging, and LoRA job tracking.

## Key Files

- `app/config.py` for repo-root storage and env defaults.
- `app/services/generation_runtime.py` for provider dispatch and persistence.
- `app/routers/datasets.py` for disk backfill and archive serving.
- `app/services/lora_trainer.py` for fal LoRA submission and polling.
- `scripts/seed_local.py` for idempotent local seed and history backfill.

## Conventions

- Keep shared storage rooted at the repo: `output/` and `datasets/`.
- `db.lora_jobs` is a Mongo collection for job state; do not recreate a filesystem `lora_jobs/` cache.
- When dataset or LoRA path conventions change, update the router, builder, trainer, seed script, and docs together.
- Backend reads provider catalogs from `../creative-studio/src/config/providers/`; keep cross-runtime schema changes in sync.

## Validation

- `cd server && python3 -m py_compile <touched files>`
- `cd server && ./run.sh`
