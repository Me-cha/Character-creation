<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" />
</div>

# Run the multi-provider media studio

AI Persona Studio is a full-stack character & media generation app:

- **FastAPI backend** (`server/`) owns all provider API keys, Mongo persistence,
  dataset packaging, and fal.ai LoRA training.
- **React + Vite frontend** (`creative-studio/`) is a thin client that talks to `/api/*`.

Provider catalogs live under [creative-studio/src/config/providers/](creative-studio/src/config/providers/)
(`imageProviders.json`, `videoProviders.json`, `audioProviders.json`,
`speechProviders.json`, `llmProviders.json`) and are the single source of truth
for both frontend UI and backend dispatch.

## Run locally

**Prerequisites:** Node.js 20+, Python 3.11+, MongoDB.

1. Install frontend deps: `cd creative-studio && npm install`
2. Copy [creative-studio/.env.example](creative-studio/.env.example) to
   `creative-studio/.env` and set `VITE_API_URL` if your API is not on
   `http://localhost:8000`.
3. Copy [server/.env.example](server/.env.example) to `server/.env` and fill in
   `MONGODB_URI`, `FAL_KEY`, `GEMINI_API_KEY`, `OPENAI_API_KEY`,
   `XAI_API_KEY`, and `OPENROUTER_API_KEY`.
4. Start both servers:
   `cd creative-studio && npm run dev`

- `dev:web` runs Vite on port 3000 and proxies `/api` → `http://localhost:8000`.
- `dev:api` runs `../server/run.sh`, which creates `server/.venv`, installs
  `server/requirements.txt`, and launches `uvicorn app.main:app` on port 8000.

## Notes

- Provider API keys live server-side only. The UI still exposes an optional
  per-provider "override" field that is forwarded as `apiKeyOverride` for that
  single request.
- Generation history, character profiles, datasets, and LoRA jobs are stored in
  MongoDB (see `server/app/db/mongo.py` for the indexed collections).
- Frontend runtime logs live in `creative-studio/logs/`; backend debug logs are
  initialized under `server/logs/debug.logs`.
- Character datasets are written to `datasets/<character>/Dataset/<trigger>_dataset/`
  and packaged under `datasets/<character>/zip/`; large archives are split into
  `.zip.NNN` parts capped at `MAX_UPLOAD_MB` (default 900 MB) before being handed
  to fal.ai for LoRA training.
- To add or change provider models / parameters, edit the JSON under
  `creative-studio/src/config/providers/`. The Python backend reads the same files.
