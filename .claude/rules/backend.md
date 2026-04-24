---
paths:
  - "server/**/*"
---

# Backend Rules

- Backend owns provider credentials, persistence, dataset packaging, and LoRA job state.
- Keep shared storage rooted at `output/` and `datasets/`.
- `db.lora_jobs` is a Mongo collection, not a filesystem cache.
- When path conventions change, update config, builders, routers, trainer, seed script, and docs together.
- Prefer targeted validation with `cd server && python3 -m py_compile <touched files>`.
