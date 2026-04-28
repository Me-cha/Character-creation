# Frontend Area Guide

## Scope

- Applies to everything under `creative-studio/`.
- The frontend is a thin client over `/api/*`; backend owns secrets and long-running jobs.

## Key Files

- `src/features/` for feature slices.
- `src/config/providers/` for the shared provider catalog JSON.
- `src/api/` for typed API clients.
- `src/types/` for cross-feature request and response shapes.

## Conventions

- Do not move provider secrets or server-only env keys into browser code.
- When model or provider schema changes, keep catalog JSON, TS types, and matching backend code aligned.
- Prefer focused edits in the owning feature slice rather than broad cross-feature rewrites.
- Preserve the existing visual language unless the task is an explicit redesign.

## Validation

- `cd creative-studio && npm run build`
- `cd creative-studio && npm run lint`
