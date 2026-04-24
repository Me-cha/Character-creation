# AI Persona Studio

## Workspace Map

- `creative-studio/` is the React 19 + Vite 6 + TypeScript client.
- `server/` is the FastAPI + Motor backend.
- `datasets/` and `output/` are shared repo-root storage used by the app.
- Provider catalogs live in `creative-studio/src/config/providers/` and are read by both runtimes.

## Operating Rules

- Keep provider API keys server-side. Do not reintroduce browser-side key fallbacks.
- Keep media files on disk and metadata/job state in MongoDB.
- Dataset archives live in `datasets/<Character>/zip/`; LoRA artifacts live in `datasets/<Character>/Lora/`.
- `_temp/` is user-owned reference material only. Do not add new runtime dependencies on `_temp/`, `tmp/`, or a root `lora_jobs/` folder.
- When a shared convention changes, update the owning code path and the AI-facing docs together.

## Validation

- Frontend build: `cd creative-studio && npm run build`
- Frontend typecheck: `cd creative-studio && npm run lint`
- Backend quick validation: `cd server && python3 -m py_compile <touched files>`
- Full local dev: `cd creative-studio && npm run dev`

## Progressive Disclosure

- Use this file for repo-wide rules only.
- If you are editing backend files, also load `server/AGENTS.md`, `server/CLAUDE.md`, or `server/llms.txt`.
- If you are editing frontend files, also load `creative-studio/AGENTS.md`, `creative-studio/CLAUDE.md`, or `creative-studio/llms.txt`.
- Use `.github/instructions/` and `.claude/rules/` for path-scoped guidance.
- Use `.claude/skills/` for repeatable workflows and `.github/prompts/*.prompt.md` for single-task slash commands.
