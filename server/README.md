# AI Persona Studio — Backend

FastAPI + Motor service that powers the studio frontend.

## What it does

- Serves provider catalogs (`/api/providers/{image|video|llm}`)
- Runs media generations (`/api/generate`) by proxying to fal / Gemini / OpenAI / Grok. API keys stay server-side.
- Enhances prompts via OpenRouter (`/api/prompts/enhance`).
- Manages characters, dataset builds, dataset zip packaging, and LoRA training jobs against fal.
- Persists everything to MongoDB.

## Run locally

```bash
cd server
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
# Populate server/.env with MONGODB_URI, FAL_KEY, GEMINI_API_KEY, OPENAI_API_KEY, XAI_API_KEY, OPENROUTER_API_KEY
python -m uvicorn app.main:app --reload --port 8000
```

Or from `creative-studio/`: `npm run dev` (boots backend + frontend concurrently).

## Environment

Reads `server/.env`. Non-VITE names take precedence; falls back to legacy `VITE_*` variants for backwards compatibility.

| Var                  | Purpose                                             |
| -------------------- | --------------------------------------------------- |
| `MONGODB_URI`        | Mongo connection string                             |
| `MONGODB_DB`         | DB name (default `ai_persona_studio`)               |
| `FAL_KEY`            | fal.ai key (video, image-edit, LoRA training)       |
| `GEMINI_API_KEY`     | Google Gemini image models                          |
| `OPENAI_API_KEY`     | OpenAI image models                                 |
| `XAI_API_KEY`        | xAI Grok (if not routed through fal)                |
| `OPENROUTER_API_KEY` | Prompt enhancement LLMs                             |
| `WORKSPACE_ROOT`     | Absolute path to repo root (auto-detected if blank) |
| `OUTPUT_DIR`         | Defaults to `<workspace>/output`                    |
| `TEMP_DIR`           | Defaults to `<workspace>/tmp`                       |
| `DATASETS_DIR`       | Defaults to `<workspace>/datasets`                  |
| `PROVIDERS_DIR`      | Defaults to `<workspace>/creative-studio/src/config/providers` |
| `LOGS_DIR`           | Defaults to `server/logs`                           |
| `MAX_UPLOAD_MB`      | Dataset archive part size (default 900)             |
