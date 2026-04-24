---
paths:
  - "creative-studio/**/*"
---

# Frontend Rules

- Frontend is a thin client over `/api/*`; keep provider secrets and server-only behavior on the backend.
- Treat `src/config/providers/` as shared cross-runtime catalog data. Keep JSON, TS types, and backend expectations aligned.
- Prefer focused feature-slice edits over broad rewrites.
- Validate with `cd creative-studio && npm run build` and `cd creative-studio && npm run lint`.
