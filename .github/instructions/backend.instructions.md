---
description: "Use when editing FastAPI, Motor, dataset, generation runtime, or LoRA training code under server/. Covers shared storage, backend-only secrets, and validation commands."
applyTo: "server/**/*.py, server/**/*.md, server/**/*.sh, server/**/*.toml"
---

# Backend Instructions

- Backend owns provider credentials, Mongo persistence, generation orchestration, dataset packaging, and LoRA job state.
- Keep shared disk state at the repo root: `output/` for generations and `datasets/` for dataset shots, character sheets, archives, and LoRA artifacts.
- `db.lora_jobs` is a Mongo collection only. Do not introduce a filesystem `lora_jobs/` cache.
- When changing dataset or LoRA path conventions, update the whole slice together: `app/config.py`, `app/services/dataset_builder.py`, `app/routers/datasets.py`, `app/services/lora_trainer.py`, and `scripts/seed_local.py`.
- Provider catalogs live in `../creative-studio/src/config/providers/`; keep backend runtime expectations aligned with the shared JSON shape.
- Prefer targeted validation with `cd server && python3 -m py_compile <touched files>` after backend edits. Use `cd server && ./run.sh` when a live API check is needed.
