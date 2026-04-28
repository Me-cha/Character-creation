# Provider Catalog Sync Map

## Shared source of truth

- `client/src/config/providers/*.json`
- `client/src/config/providers/index.ts`

## Frontend follow-through

- `client/src/types/imageGeneration.ts`
- `client/src/types/llmProvider.ts`
- `client/src/features/studio/services/providerCatalogRegistry.ts`
- Any feature or API client that depends on newly added fields

## Backend follow-through

- `server/app/providers/catalog.py`
- `server/app/routers/providers.py`
- `server/app/services/generation_runtime.py`
- `server/app/clients/`

## Validation

- `cd client && npm run build`
- `cd server && python3 -m py_compile app/providers/catalog.py app/routers/providers.py app/services/generation_runtime.py`
