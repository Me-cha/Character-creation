# Provider Catalog Sync Map

## Shared source of truth

- `creative-studio/src/config/providers/*.json`
- `creative-studio/src/config/providers/index.ts`

## Frontend follow-through

- `creative-studio/src/types/imageGeneration.ts`
- `creative-studio/src/types/llmProvider.ts`
- `creative-studio/src/features/studio/services/providerCatalogRegistry.ts`
- Any feature or API client that depends on newly added fields

## Backend follow-through

- `server/app/providers/catalog.py`
- `server/app/routers/providers.py`
- `server/app/services/generation_runtime.py`
- `server/app/clients/`

## Validation

- `cd creative-studio && npm run build`
- `cd server && python3 -m py_compile app/providers/catalog.py app/routers/providers.py app/services/generation_runtime.py`
