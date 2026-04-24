# Provider Config Backend Migration & Provider/Service Factory

Date: 2026-04-24
Owner: Studio Platform
Status: Proposed

## 1. Objective

Move the full provider/model/parameter catalog (image, video, audio, speech, LLM) from the frontend (`creative-studio/src/config/providers/*.json`) to the backend as a single source of truth, expose it via a versioned HTTP API, and refactor both runtimes around two factories:

- **Provider client factory** — dispatches a provider id + service to a concrete API client.
- **Generation service factory** — dispatches a service mode (image / video / audio / speech / llm) to the matching orchestrator.

The frontend must fetch all catalog data (providers, models, task types, parameters, defaults, labels, pricing hints) from the backend at runtime, with a typed client and first-class caching. No provider/model literal may remain inside the frontend bundle after this work.

## 2. Current State (as of 2026-04-24)

### Backend

- [server/app/providers/catalog.py](server/app/providers/catalog.py) loads JSON from `providers_dir`, which currently points to `creative-studio/src/config/providers/`.
- [server/app/routers/providers.py](server/app/routers/providers.py) exposes `GET /providers/{domain}` for `image | video | audio | speech | llm | media`, returning the shared catalog directly.
- [server/app/services/generation_runtime.py](server/app/services/generation_runtime.py) contains an ad-hoc `_select_client(provider_id, service)` switch and a `_catalog_for(service)` switch.
- Clients under [server/app/clients/](server/app/clients/) implement the `GenerationClient` protocol ad-hoc, one module per provider, exported as module-level singletons (`falClient`, `geminiClient`, etc.).
- Feature services (`prompt_enhancer`, `lora_trainer`, `dataset_builder`, `generation_jobs`) each import their own clients directly.

### Frontend

- [creative-studio/src/config/providers/index.ts](creative-studio/src/config/providers/index.ts) statically imports five JSON files and exports merged catalogs + `llmProviderCatalog`.
- [creative-studio/src/features/studio/services/providerCatalogRegistry.ts](creative-studio/src/features/studio/services/providerCatalogRegistry.ts) constructs `ProviderCatalogRegistry` singletons at module load.
- [creative-studio/src/features/studio/store/studioStores.ts](creative-studio/src/features/studio/store/studioStores.ts) builds Zustand stores from those registries synchronously at module load.
- [creative-studio/src/features/settings/pages/SettingsPage.tsx](creative-studio/src/features/settings/pages/SettingsPage.tsx) iterates `mediaProviderCatalog` + `llmProviderCatalog` directly.
- No frontend provider-catalog API client is in use yet; the studio still reads the shared JSON catalogs directly.

### Gaps vs. goal

1. Catalog files physically live under the frontend tree; backend reads them via a path hack.
2. Frontend ships the full catalog in its JS bundle; cannot be updated without a redeploy.
3. `_select_client` is an if/else ladder — not extensible, not testable, duplicates service-mode logic.
4. Studio stores initialise synchronously from catalog → cannot tolerate async loading.
5. No catalog versioning, no ETag/`If-None-Match`, no schema validation on serve.

## 3. Target Architecture

### 3.1 Catalog ownership

- New location: `server/app/providers/catalog/{image,video,audio,speech,llm}.json`.
- A schema module `server/app/providers/schema.py` defines Pydantic models:
  `ProviderCatalog`, `ProviderDefinition`, `ProviderModelDefinition`, `ModelParameterDefinition`, `LlmProviderCatalog`, etc. — mirroring the frontend TS types 1:1.
- `catalog.py` is rewritten to load + validate JSON against these Pydantic models, cache, and expose typed accessors.
- Catalog JSONs carry a top-level `version` (ISO date or semver) and an optional `minClientVersion`. The loader computes a stable SHA-256 hash per domain to serve as an ETag.

### 3.2 HTTP API (versioned under `/api/providers`)

All endpoints under the existing FastAPI router. Responses are JSON, `Cache-Control: private, max-age=60, must-revalidate`, with `ETag`.

| Method | Path                                         | Purpose                                                                                                                              |
| ------ | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| GET    | `/providers/catalog`                         | Full catalog bundle: `{ version, etag, domains: { image, video, audio, speech, llm } }`. Frontend uses this as the single load.      |
| GET    | `/providers/{domain}`                        | Single-domain catalog (back-compat with today).                                                                                      |
| GET    | `/providers/task-types`                      | Static list of supported generation types + labels (source of truth for `GenerationType`).                                           |
| GET    | `/providers/{domain}/{providerId}/{modelId}` | Individual model record (used by history/debug UIs).                                                                                 |
| GET    | `/providers/health`                          | Per-provider liveness: `{ providerId, service, hasApiKey, reachable, latencyMs }`. Guarded, only callable by authenticated sessions. |

The catalog schema no longer carries browser env-key metadata; provider API key configuration is expressed only via labels, storage keys, and docs URLs.

### 3.3 Backend: provider client factory

```
server/app/providers/
  __init__.py
  catalog/                     # JSON catalogs (moved from creative-studio)
  schema.py                    # Pydantic models
  catalog.py                   # load + validate + hash + cache
  registry.py                  # ProviderClientRegistry  (new)
  factory.py                   # ProviderClientFactory + ServiceFactory (new)
```

`registry.py`:

- `ProviderClientRegistry` — singleton populated at import time.
- `register(provider_id, service, client)` decorator for each client module.
- `get(provider_id, service) -> GenerationClient` with clear `UnknownProviderError`.
- Supports aliases (e.g. `grok` service `image` → `fal` client with config override).

`factory.py`:

- `ProviderClientFactory.build(request_ctx) -> GenerationClient` — consults registry + validates capability (`model.supportsGenerationTypes` etc.) before returning client.
- `GenerationServiceFactory.build(service) -> GenerationService` — returns a service-specific orchestrator (`ImageGenerationService`, `VideoGenerationService`, `AudioGenerationService`, `SpeechGenerationService`). Each orchestrator owns its validation, dispatch, cost calc, artifact persistence, and Mongo write. `generation_runtime.execute_generation` becomes a thin router that delegates to the factory.

Client modules self-register:

```python
# server/app/clients/fal.py
from ..providers.registry import ProviderClientRegistry

class FalClient:
    async def generate(self, ctx): ...

falClient = FalClient()
ProviderClientRegistry.register("fal", ["image", "video", "audio", "speech"], falClient)
```

### 3.4 Frontend: runtime-loaded catalog

```
creative-studio/src/
  api/providers.ts                     # typed client for /providers/*
  features/providers/
    hooks/useProviderCatalog.ts        # TanStack Query hook → bundle endpoint
    context/ProviderCatalogProvider.tsx# Suspense boundary + error fallback
    services/providerCatalogRegistry.ts# moved here (unchanged class, built from fetched catalog)
    services/providerCatalogFactory.ts # builds registries per domain + media merge
```

Key changes:

- Delete `src/config/providers/*.json` and `src/config/providers/index.ts` after backend ships the new endpoint.
- `providerCatalogRegistry.ts` moves to `features/providers` and is no longer module-instantiated. Registries are built inside `useMemo` from catalog data returned by the hook.
- `AppProviders` wraps the app in `<ProviderCatalogProvider>` that:
  - Calls `useProviderCatalog()` with `{ suspense: true, staleTime: 5 min }`.
  - Renders a spinner while loading; an error boundary for failure.
  - Provides `{ image, video, audio, speech, llm, media, registries, version }` via React context.
- Studio stores (`studioStores.ts`) are refactored so `createStudioStore` takes a `registry` that is injected via a hook at render time, not module top-level. Options:
  1. Convert stores into `useStudioStoreFor(mode)` hooks that internally call `useContext(ProviderCatalogContext)`, create/cache a `useRef` store once catalog is ready.
  2. Keep Zustand stores but initialise them lazily on first access, reading the global `providerCatalog` from a module-level setter the provider updates after fetch. (Chosen — smaller blast radius.)
- `SettingsPage`, any LLM-using feature (`prompt-enhancement`, `character-creation`), and `providerCatalogRegistry` consumers read from context/hook instead of JSON imports.
- A typed provider-catalog client returns strongly-typed `CatalogBundle`. ETag stored in Zustand persist slice; subsequent loads send `If-None-Match`.

### 3.5 Contract parity

- Backend `schema.py` and frontend `src/types/imageGeneration.ts` + `src/types/llmProvider.ts` must stay in lockstep. CI check (see §7) fails if they drift.
- Generation-type enum (`text-to-image`, …) becomes a generated TS union from `GET /providers/task-types`.

## 4. Work Breakdown

### Phase 0 — Foundations (no behaviour change)

1. Add Pydantic schema module (`server/app/providers/schema.py`) and validate existing JSON in a unit test. Fail fast on drift.
2. Add `version` + content hash helpers in `catalog.py` without moving files yet.
3. Introduce `ProviderClientRegistry` and re-route `generation_runtime._select_client` through it (keep module exports identical).

### Phase 1 — Backend factory refactor

4. Extract service-specific orchestrators from `generation_runtime.py` into `server/app/services/generation/{image,video,audio,speech}_service.py`. Shared helpers (`_persist_outputs`, `_save_record`, cost calc) move to `server/app/services/generation/common.py`.
5. Add `GenerationServiceFactory`; update `routers/generate.py` to call the factory. Keep public request/response shapes unchanged.
6. Introduce a typed `ProviderCapability` check (model supports generation type, required reference images) inside the orchestrator base class so the factory guarantees it.

### Phase 2 — Move catalog files

7. Move `creative-studio/src/config/providers/*.json` → `server/app/providers/catalog/`.
8. Update `config.providers_dir` default to `_SERVER_ROOT / "app" / "providers" / "catalog"`.
9. Delete frontend JSON imports once (8) lands; temporarily leave the `index.ts` file empty with a deprecation comment to avoid breaking build until Phase 3 completes.

### Phase 3 — Backend API expansion

10. Rewrite `routers/providers.py`:
    - Add `/providers/catalog` bundle endpoint with ETag.
    - Add `/providers/task-types` endpoint sourced from a single `generation_types.json` (new).
    - Add per-model fetch endpoint.
    - Add `/providers/health` with async fan-out using `httpx.AsyncClient` (best-effort, 2 s timeout per provider, never blocks).
11. Response models defined in `server/app/models/providers.py` (Pydantic) for OpenAPI coverage.
12. Write integration tests: 200 + ETag, 304 on `If-None-Match`, 404 unknown domain/provider, key redaction.

### Phase 4 — Frontend runtime integration

13. Expand `src/api/providers.ts`:
    - `fetchCatalogBundle(signal, etag) -> { status: 'fresh' | 'not-modified', bundle?, etag }`.
    - Typed responses mirroring backend.
14. Add `features/providers/` folder (hook, context, provider, registry moves in).
15. Swap `AppProviders` in `src/app/` to include `<ProviderCatalogProvider>` under `QueryClientProvider`.
16. Refactor `providerCatalogRegistry.ts` to be constructed per-render via `useProviderCatalog()`; keep class API unchanged.
17. Refactor `studioStores.ts`:
    - Replace module-level `create*StudioStore` calls with a `useStudioStoreFor(mode)` hook backed by a lazy Zustand factory that receives the registry from context.
    - Persist key stays the same to preserve user session state.
18. Refactor `SettingsPage.tsx` to read catalogs from the provider hook.
19. Refactor prompt-enhancement + character-creation services to consume the LLM catalog via the hook (not the JSON import).
20. Delete `src/config/providers/` entirely; update `tsconfig` paths if any reference it.

### Phase 5 — Versioning, cache, observability

21. Add catalog version label in Settings UI (footer) for support/debugging.
22. If `bundle.minClientVersion` exceeds build version, show a non-blocking banner asking for reload.
23. Backend structured logs on `catalog_load`, `catalog_serve`, `provider_client_dispatch` with `provider_id`, `service`, `model_id`, `duration_ms`.
24. Metrics hooks (optional, behind `settings.metrics_enabled`): `providers_catalog_requests_total`, `providers_catalog_etag_hits_total`.

### Phase 6 — Cleanup

25. Remove compatibility shims.
26. Update [docs/codebase/](docs/codebase/) and [README.md](README.md) to describe new locations.
27. Update repo memory (`/memories/repo/character-creation.md`) with new paths.

## 5. Risks & Mitigations

| Risk                                                                         | Impact | Mitigation                                                                                                                                     |
| ---------------------------------------------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Studio stores currently assume synchronous catalogs; refactor may regress UX | High   | Ship Phase 4 behind Suspense fallback; snapshot tests for store hydration; keep `persist` keys stable.                                         |
| Catalog JSON invalid under new Pydantic schema                               | Medium | Phase 0 validates current JSON before any move; fix violations before Phase 2.                                                                 |
| Frontend offline / backend down on first load                                | Medium | Ship a minimal bootstrap catalog (JSON baked into `dist` at build time from backend endpoint) as a fallback — see §6.1.                        |
| Provider registry double-registration on hot reload                          | Low    | Idempotent `register()`; overwrite + log.                                                                                                      |
| Contract drift between Pydantic schema and TS types                          | Medium | Add CI step to codegen TS types from Pydantic (`datamodel-code-generator`) or, failing that, a snapshot test ensuring JSON shape matches both. |

### 6. Open Decisions

1. **TS type source of truth** — choose between (a) hand-written TS, validated by a contract test, or (b) generated TS from backend Pydantic via `datamodel-code-generator`. Recommend (a) initially to avoid build-chain churn.
2. **Bootstrap catalog** — do we need offline fallback? Vite build can inline the last-known-good catalog by calling the dev backend at build time, committed as `src/generated/provider-catalog.bootstrap.json`. Recommend yes, regenerated via `npm run catalog:sync`.
3. **Auth on catalog endpoints** — currently open; after this migration, gate `/providers/health` and `/providers/catalog` behind the session token used by the rest of the API.
4. **LLM vs. media merging** — keep LLM separate from `media` catalog (current behaviour). Confirm with product.

## 7. Testing Strategy

### Backend

- Unit: Pydantic validation over every catalog file; registry registration idempotency; factory selects correct client per `(provider_id, service)`; catalog schema excludes browser env-key metadata.
- Integration (pytest + `httpx.AsyncClient`): `/providers/catalog` 200/304/ETag; `/providers/task-types`; `/providers/{domain}/{providerId}/{modelId}` 200/404.
- Contract: golden-file snapshot of sanitized catalog response; CI diff alerts on accidental shape changes.
- Regression: existing generation-runtime tests re-run untouched.

### Frontend

- Unit (vitest): `useProviderCatalog` returns merged registries; error boundary renders on 500; ETag re-use short-circuits.
- Store: hydrate `useImageStudioStore` after a simulated catalog fetch; confirm persisted selections restored.
- Component: `SettingsPage` renders keys rows from mocked catalog; `StudioPage` selects default provider/model once catalog loads.
- E2E (Playwright, smoke): load studio, switch service modes image → video → audio → speech, generate a stub.

### Cross-cutting

- CI job `provider-contract` runs backend + frontend tests together and fails on schema drift.

## 8. Rollout

1. Land Phase 0–1 in a PR with no behaviour change (pure refactor). Deploy backend.
2. Land Phase 2 (move files) and Phase 3 (API expansion) together — backend deploys first.
3. Land Phase 4 behind a feature flag `VITE_PROVIDERS_FROM_BACKEND=1`. Dev verifies parity, then flip default in staging.
4. Remove feature flag + delete frontend JSON imports in Phase 6 cleanup PR.
5. Monitor logs/metrics for one week before deprecating any back-compat code.

Rollback: each phase is independent; reverting Phase 4 restores JSON imports from git history.

## 9. Acceptance Criteria

- No provider/model literal exists in `creative-studio/src/` (grep `fal-ai/|models/gemini-|openai|grok-imagine` in `src/` returns only type definitions and helper utilities).
- `GET /providers/catalog` returns a valid bundle for image, video, audio, speech, and llm domains; schema matches Pydantic models; ETag honoured.
- Backend provider dispatch routes exclusively through `ProviderClientRegistry`; `_select_client` is removed.
- `GenerationServiceFactory.build(service)` handles all current service modes and is the only entry point from `routers/generate.py`.
- Frontend successfully boots with mocked network returning a catalog bundle; no JSON import under `src/config/providers/`.
- All listed tests pass in CI; `npm run build` and backend `pytest` green.

## 10. Out of Scope

- New providers or models (catalog content is unchanged by this migration).
- Backend authz overhaul beyond gating `/providers/health`.
- Cost-calculator refactor (stays in `cost_calculator.py`).
- LoRA training orchestration refactor (separate initiative).

## 11. References

- [server/app/providers/catalog.py](server/app/providers/catalog.py)
- [server/app/routers/providers.py](server/app/routers/providers.py)
- [server/app/services/generation_runtime.py](server/app/services/generation_runtime.py)
- [creative-studio/src/config/providers/index.ts](creative-studio/src/config/providers/index.ts)
- [creative-studio/src/features/studio/services/providerCatalogRegistry.ts](creative-studio/src/features/studio/services/providerCatalogRegistry.ts)
- [creative-studio/src/features/studio/store/studioStores.ts](creative-studio/src/features/studio/store/studioStores.ts)
- [creative-studio/src/features/settings/pages/SettingsPage.tsx](creative-studio/src/features/settings/pages/SettingsPage.tsx)
- [creative-studio/src/api/providers.ts](creative-studio/src/api/providers.ts)
