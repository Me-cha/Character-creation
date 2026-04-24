<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" />
</div>

# Run the multi-provider media studio

AI Persona Studio is a full-stack character & media generation app:

- **FastAPI backend** (`server/`) owns all provider API keys, Mongo persistence,
  dataset packaging, and fal.ai LoRA training.
- **React + Vite frontend** (`src/`) is a thin client that talks to `/api/*`.

Provider catalogs live under [src/config/providers/](src/config/providers/)
(`imageProviders.json`, `videoProviders.json`, `llmProviders.json`) and are the
single source of truth for both frontend UI and backend dispatch.

## Run locally

**Prerequisites:** Node.js 20+, Python 3.11+, MongoDB.

1. Install frontend deps: `npm install`
2. Copy [.env.example](.env.example) to `.env` and fill in `MONGODB_URI`,
   `FAL_KEY`, `GEMINI_API_KEY`, `OPENAI_API_KEY`, `XAI_API_KEY`,
   `OPENROUTER_API_KEY`. The legacy `VITE_*` aliases are still accepted.
3. Start both servers:
   `npm run dev`
   - `dev:web` runs Vite on port 3000 and proxies `/api` → `http://localhost:8000`.
   - `dev:api` runs `server/run.sh`, which creates `server/.venv`, installs
     `server/requirements.txt`, and launches `uvicorn app.main:app` on port 8000.

## Notes

- Provider API keys live server-side only. The UI still exposes an optional
  per-provider "override" field that is forwarded as `apiKeyOverride` for that
  single request.
- Generation history, character profiles, datasets, and LoRA jobs are stored in
  MongoDB (see `server/app/db/mongo.py` for the indexed collections).
- Character datasets are written to `datasets/<character>/Dataset/<trigger>_dataset/`
  and packaged to multi-part `.zip.NNN` chunks capped at `MAX_UPLOAD_MB` (default
  900 MB) before being handed to fal.ai for LoRA training.
- To add or change provider models / parameters, edit the JSON under
  `src/config/providers/`. The Python backend reads the same files.
