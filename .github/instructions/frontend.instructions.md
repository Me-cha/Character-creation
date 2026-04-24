---
description: "Use when editing React, Vite, dataset UI, or provider catalog code under creative-studio/. Covers thin-client boundaries, shared catalog alignment, and validation commands."
applyTo: "creative-studio/src/**/*.ts, creative-studio/src/**/*.tsx, creative-studio/src/**/*.css, creative-studio/package.json, creative-studio/**/*.md"
---

# Frontend Instructions

- The frontend is a thin client over `/api/*`; do not move provider secrets, provider credentials, or long-running job logic into browser code.
- Shared provider catalog source lives in `src/config/providers/`; when the model shape changes, keep the catalog JSON, TS types, and matching backend runtime code aligned.
- Prefer edits inside the owning feature slice under `src/features/` and typed clients under `src/api/`.
- Dataset UI depends on backend-provided URLs (`imageUrl`, `characterSheetUrl`, archive endpoints). Keep the UI and payload types aligned with backend responses.
- Validate frontend changes with `cd creative-studio && npm run build` and `cd creative-studio && npm run lint`.
