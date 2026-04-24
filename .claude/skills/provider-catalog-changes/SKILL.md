---
name: provider-catalog-changes
description: "Use for adding, removing, or retuning provider models, parameters, or services across the shared catalog JSON and backend/frontend wiring. Covers sync points, validation, and source-of-truth rules."
argument-hint: "provider, service mode, model, or catalog issue"
---

# Provider Catalog Changes

## When to Use

- Adding a new provider, model, or parameter.
- Fixing mismatches between catalog JSON, frontend types, and backend runtime behavior.
- Extending support for image, video, audio, speech, or llm services.

## Procedure

1. Start from the [frontend map](../../../creative-studio/llms.txt) and [backend map](../../../server/llms.txt).
2. Edit the shared catalog under `creative-studio/src/config/providers/`.
3. If the catalog shape changes, update the corresponding TS types and backend runtime or client code listed in [sync map](./references/sync-map.md).
4. Keep provider credentials server-side. Frontend provider metadata should stay UI-only.
5. Validate with `cd creative-studio && npm run build` and targeted `cd server && python3 -m py_compile <touched files>`.

## Output

- Identify the source of truth for the change.
- List all synced files.
- Report frontend and backend validation.
