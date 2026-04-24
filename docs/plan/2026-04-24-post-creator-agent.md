# Post Creator Agent — Tool-Using Orchestration Plan

> Status: Draft · Author: Copilot planning pass · Date: 2026-04-24
>
> Supersedes the "planning-only" slice in [2026-04-24-post-creator-service.md](./2026-04-24-post-creator-service.md). That document captured what we already shipped (single-shot LLM planner at `/api/post-creator/plan` + chat confirm flow). This plan defines the next evolution: an **autonomous agent** that uses the studio's existing generation services as **tools** to actually produce finished posts end-to-end.

---

## 1. Goal

Turn the Post Creator from a _planner_ into an _agent_ that can take a single natural-language brief and drive the full production loop — clarify → plan → generate images → animate → add audio/speech → assemble the post — using the character's saved defaults and any references the user drops in.

Target experience, phrased the way the user framed it:

> "https://www.instagram.com/p/DV_Ed-rDHhe/ — create a post for **Myra** like this using **Seedance 2.0 Fast**."

The agent should:

1. Recognize the Instagram URL as a visual reference and ingest it.
2. Load Myra's persona, character sheet, latest approved dataset shots, and latest trained LoRA.
3. Clarify only the truly missing details (e.g. _reel length?_ _caption tone?_) — not re-ask what defaults already cover.
4. Plan a shot list + caption + voiceover.
5. Call the correct generation services in order:
   - `generate_image` (text-to-image with Myra's LoRA) → keyframe(s)
   - `generate_video` (Seedance 2.0 Fast image-to-video) → reel
   - `generate_speech` or `generate_audio` → voiceover / music
6. Persist artifacts, return a single "post package" (media + caption + hashtags + metadata).
7. Stream each reasoning/tool step to the UI so the user can watch or intervene.

The architecture should feel like **Claude Code / LangGraph / OpenAI Agents SDK**: an LLM loop with typed tools, a finite set of states, durable sessions, and streamed progress.

---

## 2. What exists today

Short inventory so the plan reuses, not rebuilds.

### Backend ([server/app/](../../server/app/))

- [services/post_creator.py](../../server/app/services/post_creator.py) — existing single-shot planner + chat session persistence (`post_creator_plans`, `post_creator_chat_sessions`). Uses `openrouterClient.generate_text` and returns a `PostCreationPlan` JSON blob.
- [services/generation_runtime.py](../../server/app/services/generation_runtime.py) — `execute_generation(GenerateRequest) -> GenerateResponse`. Dispatches to `fal`, `gemini`, `openai`, `openrouter` clients for `image | video | audio | speech`. Writes artifacts to disk + Mongo.
- [services/generation_jobs.py](../../server/app/services/generation_jobs.py) — background queue wrapper used by `/api/generate` (fire-and-poll).
- [services/prompt_enhancer.py](../../server/app/services/prompt_enhancer.py) — prompt upgrade via OpenRouter.
- [services/llm_runtime.py](../../server/app/services/llm_runtime.py) — shared LLM key + model resolver.
- [routers/post_creator.py](../../server/app/routers/post_creator.py) — REST + SSE (`/api/post-creator/chat/sessions/{id}/stream`).
- [providers/catalog.py](../../server/app/providers/catalog.py) — loads image/video/audio/speech/llm catalogs from shared JSON.
- [models/character.py](../../server/app/models/character.py) — `CharacterInput` already has `postDefaults` (image/video/speech provider+model, voiceId, loraUrls).
- `db.post_creator_chat_sessions` — chat state with `draft` + `messages` + status machine `idle | awaiting_confirmation | running | completed | failed`.

### Frontend ([creative-studio/src/](../../creative-studio/src/))

- [features/post-creator/pages/PostCreatorPage.tsx](../../creative-studio/src/features/post-creator/pages/PostCreatorPage.tsx)
- [features/post-creator/services/postCreatorService.ts](../../creative-studio/src/features/post-creator/services/postCreatorService.ts)
- [api/postCreator.ts](../../creative-studio/src/api/postCreator.ts)

### Gaps vs. the agent vision

- `openrouterClient.generate_text` has **no tool-calling loop**. It takes a `system`+`user` string and returns text.
- No URL/asset ingestion pipeline (Instagram/X posts are not fetched, scraped, or vision-inspected).
- No cross-step dependency handling (keyframe output URL feeding into `image-to-video` input).
- No agent-scoped `post_runs` collection linking plan → tool calls → artifacts → final bundle.
- Chat workflow is linear: _user msg → confirm → one LLM call → done_. No true ReAct loop.
- UI does not visualize tool calls, intermediate artifacts, or an interruption point.

---

## 3. Example end-to-end trace (what we are building toward)

User submits in chat:

> `https://www.instagram.com/p/DV_Ed-rDHhe/` — make this style of reel for **Myra**, use **Seedance 2.0 Fast**, ~6 seconds, moody monsoon vibe, voiceover in Hindi-English mix.

Agent trace (streamed to UI):

| Step | Kind      | Tool                        | Notes                                                                                                                                                               |
| ---- | --------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | reasoning | —                           | "User wants Instagram-style reel for Myra. Detected URL + target model."                                                                                            |
| 2    | tool_call | `resolve_character_context` | `{ characterId: "myra" }` → persona, lora url, approved shot count, defaults                                                                                        |
| 3    | tool_call | `ingest_reference_url`      | `{ url: "https://instagram.com/…" }` → cover image URL + caption text + detected mood tags                                                                          |
| 4    | tool_call | `analyze_reference_images`  | vision LLM tags: palette, wardrobe, lighting, motion cues                                                                                                           |
| 5    | tool_call | `select_dataset_references` | goal="moody monsoon reel", desiredCategories=[hero, environment, motion], count=3 → picks best shots from Myra's dataset by reading each shot's `prompt` + `intent` |
| 6    | reasoning | —                           | Decide: 1 keyframe (flux-lora-fast) seeded by picked hero shot → Seedance 2.0 Fast i2v 6s with picked shots as `image_urls` → TTS                                   |
| 7    | ask_user  | clarification               | "Caption voice: confident or dreamy?" (only if truly ambiguous)                                                                                                     |
| 8    | tool_call | `generate_image`            | image-to-image on Myra LoRA using `select_dataset_references.picks[0]` as seed                                                                                      |
| 9    | tool_call | `generate_video`            | Seedance 2.0 Fast image-to-video, startImage = step 8 output, image_urls = picked shots                                                                             |
| 10   | tool_call | `generate_speech`           | OpenRouter TTS with Myra's saved voiceId, script from plan                                                                                                          |
| 11   | tool_call | `compose_post_package`      | bundle media + caption + hashtags + alt-text                                                                                                                        |
| 12   | final     | —                           | Emits `PostRunResult` with artifacts, costs, review links                                                                                                           |

At any step the UI can show intermediate artifacts and a "regenerate this step" button — state is durable so a single step can be retried without re-running the whole chain.

---

## 4. Agent architecture

Two layers: a **state graph** (explicit nodes + transitions — LangGraph-style) and a **reasoning loop inside specific nodes** (LLM with tool-calling — Claude Code-style). This matches how Claude Code / LangGraph structure long workflows: deterministic glue, creative reasoning only where it adds value.

### 4.1 State graph

```
                   ┌─────────────┐
  user message ──► │  INTAKE     │  parse intent, extract urls, load character
                   └──────┬──────┘
                          ▼
                   ┌─────────────┐
                   │  CLARIFY    │  at most N questions; skip when defaults suffice
                   └──────┬──────┘
                          ▼
                   ┌─────────────┐
                   │  INGEST     │  fetch + vision-analyze external refs
                   └──────┬──────┘
                          ▼
                   ┌─────────────┐
                   │  PLAN       │  LLM produces PostCreationPlan v2 with tool steps
                   └──────┬──────┘
                          ▼
                   ┌─────────────┐  ◄── retry / regenerate single step
                   │  EXECUTE    │  loop: pick next step → run tool → store artifact
                   └──────┬──────┘
                          ▼
                   ┌─────────────┐
                   │  ASSEMBLE   │  build post package, caption variants, alt text
                   └──────┬──────┘
                          ▼
                   ┌─────────────┐
                   │  REVIEW     │  optional human review; allow `regenerate(step)`
                   └──────┬──────┘
                          ▼
                   ┌─────────────┐
                   │  DONE       │  final PostRunResult persisted, SSE `done`
                   └─────────────┘
```

Terminal states: `DONE`, `FAILED`, `CANCELED`. Interrupt states: `AWAITING_USER` (clarify / review).

### 4.2 Reasoning loop (PLAN + EXECUTE nodes)

PLAN calls an LLM with tools defined (section 5). The model emits either:

- a **final plan** JSON (list of `AgentStep`) → transition to EXECUTE, **or**
- a **tool call** (e.g. `analyze_reference_images`) which the runtime satisfies and feeds back (ReAct-style), **or**
- an **ask_user** message → transition to CLARIFY.

EXECUTE is mostly deterministic: iterate `plan.steps` in order, resolve `$ref` bindings (e.g. `step[1].artifacts[0].url` becomes the `startImage` for step 2), call `execute_generation`, persist artifact URLs, stream progress. When a step fails we re-enter the LLM loop with the error message to let the model choose a fallback model or regenerate a prompt.

### 4.3 Model & runtime choice

- Primary agent LLM (default): **OpenRouter `deepseek/deepseek-v3.2-exp`** (DeepSeek V3.2). Strong tool-calling, low cost, good for the ReAct loop. Registered in `llmProviders.json` under the new `post-creator-agent` use case and marked as the catalog default.
- Alternates exposed in the selector: `anthropic/claude-sonnet-4.5`, `google/gemini-2.5-pro`, `google/gemini-2.5-flash`, `openai/gpt-4.1-mini` — any OpenRouter model with native tool calling. The user picks one per session from the UI (see §12.1); the chosen id overrides the default for that run.
- Resolution order for which LLM a run uses: session selector → `character.postDefaults.defaultLlmModelId` → catalog default (`deepseek/deepseek-v3.2-exp`).
- Implementation: native **OpenRouter tool calling** (`tools`, `tool_choice`, multi-turn). No LangChain/LangGraph Python dep; build the ~200 LoC loop inline, modeled on the OpenAI / Anthropic SDK examples. Rationale: fewer deps, matches existing lean stack.
- Vision analysis for uploaded images + ingested thumbnails: Gemini 2.5 Pro via OpenRouter (image modality), called as a separate tool. DeepSeek V3.2 is text-only, so the primary loop never sees pixels directly; it consumes the vision tool's structured output.

---

## 5. Tool catalog

Tools are thin wrappers over existing services. Each tool has:

- **schema**: JSON Schema advertised to the LLM
- **handler**: async Python fn returning JSON-serializable dict
- **side effects**: either read-only (fast) or side-effectful (persisted artifact)

### 5.1 Character & reference tools

| Tool                        | Purpose                                                                                                                                                                                                               | Backs onto                                                    |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `resolve_character_context` | Load persona, trigger word, LoRA URLs, aspect ratio, post defaults, approved shots.                                                                                                                                   | Mongo `characters`, `datasets`, `lora_jobs`                   |
| `list_character_defaults`   | Returns the selected provider/model/voiceId for image/video/speech per character.                                                                                                                                     | `CharacterPostDefaults`                                       |
| `list_dataset_shots`        | List the character's dataset shots with `id`, `label`, `category`, `framing`, `intent`, `prompt`, `caption`, `approved`, `imageUrl`, `aspectRatio` — so the agent can browse references **by meaning**, not by index. | Mongo `datasets` + `characters.datasetPlan`                   |
| `select_dataset_references` | Agent-driven picker: given a goal + deliverable + required categories/framings, returns the N best-matching shots from the dataset. See §5.5.                                                                         | `list_dataset_shots` + semantic ranking                       |
| `ingest_reference_url`      | Fetch a public URL (Instagram, X/Twitter, TikTok, generic web) → cover image + og: metadata + caption/body text.                                                                                                      | New `services/reference_ingest.py` (httpx + oEmbed / OG tags) |
| `download_reference_media`  | Download an image/video URL into the run folder, return local URL.                                                                                                                                                    | httpx → `datasets/<char>/posts/<runId>/refs/`                 |
| `analyze_reference_images`  | Vision LLM pass: palette, wardrobe, lighting, framing, motion suggestions.                                                                                                                                            | OpenRouter multimodal call                                    |
| `extract_urls_from_text`    | Helper to pre-parse user message before calling ingest.                                                                                                                                                               | Local regex                                                   |

### 5.2 Generation tools (thin wrappers over `execute_generation`)

| Tool              | Service  | Typical use                                           |
| ----------------- | -------- | ----------------------------------------------------- |
| `generate_image`  | `image`  | text-to-image, image-to-image, edit                   |
| `generate_video`  | `video`  | text-to-video, image-to-video (Seedance, Veo, Kling…) |
| `generate_audio`  | `audio`  | background music / SFX                                |
| `generate_speech` | `speech` | voiceover / dialogue using character voiceId          |
| `enhance_prompt`  | —        | call prompt enhancer on a draft prompt                |

Each generation tool accepts a **normalized schema** derived from the provider catalog parameter definitions, not raw provider-specific keys. The wrapper:

1. Resolves `providerId`/`modelId` from explicit args → character default → catalog default.
2. Expands `$characterTrigger` / `$characterLora` / `$ref{stepId.artifact}` placeholders.
3. Calls `execute_generation` (sync path is fine; the agent already runs async).
4. Returns `{ stepId, artifacts: [{ kind, url, localPath, mimeType }], durationMs, costUsd }`.

### 5.3 Orchestration tools

| Tool                   | Purpose                                                              |
| ---------------------- | -------------------------------------------------------------------- |
| `ask_user`             | Send a clarifying question. Agent **must** pause until reply.        |
| `compose_post_package` | Assemble final bundle: media artifacts, caption, hashtags, alt text. |
| `regenerate_step`      | Re-run a previous step with optional prompt/parameter overrides.     |
| `cancel_run`           | Cooperative stop; only callable from UI, not from LLM.               |

### 5.4 Registration

Add [server/app/services/agent/tools.py](../../server/app/services/agent/tools.py) with a registry:

```python
TOOLS: dict[str, AgentTool] = {
    "resolve_character_context": AgentTool(schema=..., handler=...),
    "list_dataset_shots":        AgentTool(schema=..., handler=...),
    "select_dataset_references": AgentTool(schema=..., handler=...),
    "ingest_reference_url":      AgentTool(schema=..., handler=...),
    "generate_image":            AgentTool(schema=..., handler=...),
    ...
}
```

The LLM payload is built from `TOOLS[*].schema`.

### 5.5 Dataset-aware reference selection

This is the core of "the agent picks useful references from the dataset itself." The dataset already stores rich metadata per shot that the agent can read:

- `DatasetShotEntry.prompt` — the prompt that _generated_ the image (e.g. "Myra laughing in golden-hour window light, shoulders up, film grain").
- `DatasetShotEntry.label` + `category` — e.g. `hero`, `portrait`, `waist-up`, `full-body`, `expression`, `motion`, `detail`, `environment` (see `DATASET_SHOT_BLUEPRINTS` in [dataset_builder.py](../../server/app/services/dataset_builder.py)).
- `CharacterRecord.datasetPlan.shots[*]` — `framing` + `intent` + `basePrompt` per shot id.
- `approved` flag + `imageUrl` + optional `caption`.

The agent therefore does **not** need to see the pixels to pick references. It can reason over labels + prompts + intent, which is exactly what text LLMs are good at.

#### 5.5.1 `list_dataset_shots`

Returns a compact, paginated listing the LLM can reason over:

```json
{
  "characterId": "…",
  "triggerWord": "myra",
  "shots": [
    {
      "id": "hero-front",
      "label": "Hero Front",
      "category": "hero",
      "framing": "clean front-facing half-body hero frame",
      "intent": "establish the signature identity, styling, and proportions",
      "prompt": "myra, front-facing half-body hero frame, soft key light, …",
      "caption": "Myra hero front, neutral backdrop",
      "approved": true,
      "imageUrl": "/api/files/datasets/Myra/Dataset/myra_dataset/hero-front.png",
      "aspectRatio": "3:4"
    },
    ...
  ]
}
```

Filters (all optional): `approvedOnly` (default true), `categories: ["hero","environment"]`, `limit` (default 24), `query` (free-text, used by the handler to do a cheap keyword prefilter over `prompt`+`caption`+`intent`).

#### 5.5.2 `select_dataset_references`

Agent-facing picker. The LLM passes a structured brief:

```json
{
  "goal": "moody monsoon reel, editorial",
  "deliverable": "instagram-reel",
  "desiredCategories": ["hero", "environment", "motion"],
  "mustShow": ["face identity", "wardrobe continuity"],
  "avoid": ["close-up hands only", "back-of-head shots"],
  "aspectRatio": "9:16",
  "count": 3
}
```

The handler does **two-stage selection**:

1. **Rule filter** — `approved = true`, categories intersect `desiredCategories` if supplied, aspect compatible with target.
2. **LLM re-rank** — single short OpenRouter call that passes the filtered shots (id + label + prompt + intent) plus the goal, and asks for top-N ids with a one-sentence reason each. Falls back to simple keyword scoring if the LLM is unavailable.

Return shape the agent can feed directly into `generate_video` / `generate_image` as `referenceAssetUrls`:

```json
{
  "picks": [
    {
      "shotId": "hero-front",
      "imageUrl": "/api/files/datasets/Myra/Dataset/myra_dataset/hero-front.png",
      "reason": "Matches hero identity + 9:16 reframe-safe; sets wardrobe anchor."
    },
    ...
  ],
  "rejected": [
    { "shotId": "detail-hands", "reason": "Close crop; won't help a full-body reel." }
  ],
  "usedStrategy": "llm-rerank" | "keyword-fallback"
}
```

Guardrails:

- If there are fewer than `count` approved shots after the rule filter, return whatever matched and mark the run for an `ask_user` _"we only found N matching references, continue?"_.
- Reference picks are always expressed as **`imageUrl` (served URL)**, not file paths — so they work through `/api/files/datasets/…` for downstream providers that require http inputs.
- The run persists `picks` + `rejected` + `reason` under `post_runs.stepStates[*].resolvedArgs.dataset_refs` so users can audit why a given shot was chosen.

#### 5.5.3 How the agent uses it

Default PLAN prompt tells the model: _"Before generating any visual, call `list_dataset_shots` (or `select_dataset_references` when you know the goal) to ground the post in the character's own photo set. Prefer dataset shots for identity anchoring; use external references (Instagram/X) only for style cues."_

EXECUTE then feeds the picked `imageUrl`s into `generate_image` (as `image-to-image` seed) or into `generate_video` (as `startImage` for `image-to-video`, or as `image_urls` for `reference-to-video` models like Seedance 2.0's multi-ref mode).

Resolver bindings work like:

```jsonc
{
  "tool": "generate_video",
  "args": {
    "service": "video",
    "providerId": "openrouter",
    "modelId": "bytedance/seedance-2.0/fast",
    "generationType": "image-to-video",
    "prompt": "…",
    "parameters": {
      "startImage": "$ref{step_select_refs.picks[0].imageUrl}",
      "image_urls": "$ref{step_select_refs.picks[*].imageUrl}",
    },
  },
}
```

#### 5.5.4 Character-sheet priority

`dataset.characterSheetUrl` (single composite sheet) is always a **first-class reference**. `select_dataset_references` includes it as a virtual pick with id `character-sheet` when the goal involves identity locking, and the ranking prompt is told to prefer it for identity continuity over any single shot.

---

## 6. Character defaults & "do not re-ask"

Stored on `CharacterInput.postDefaults` already. The agent resolves, in order:

1. Explicit value from user message (parsed by INTAKE or provided in tool args).
2. `character.postDefaults.*`.
3. First model in the relevant catalog that supports the inferred generation type.

Rules:

- If the user names a model (e.g. "Seedance 2.0 Fast"), run a fuzzy match over the video catalog labels. On miss, `ask_user` with the top 3 candidates.
- If a deliverable (reel) maps to a service (`video`) that has a default in `postDefaults`, do **not** ask.
- Missing voiceId only blocks speech steps. The agent should skip speech gracefully if no voiceId and the user didn't explicitly request narration.
- Dataset references are sourced automatically via `select_dataset_references`; the agent does not ask the user to hand-pick images when the character has approved shots. It only asks when the filtered pool is empty.

### 6.1 Input defaults — full resolution chain

Every parameter the agent sends to `execute_generation` has a **four-tier fallback chain**. The agent fills missing values silently; it only prompts the user when _all four tiers_ are empty and the parameter is required by the chosen model.

| Tier | Source                                                      | Example                                                                    |
| ---- | ----------------------------------------------------------- | -------------------------------------------------------------------------- |
| 1    | Explicit value in the user message / tool args              | "…use Seedance 2.0 Fast, 6 seconds, Hindi-English voice"                   |
| 2    | `character.postDefaults.*` (per-character saved preference) | `speechVoiceId: "af_bella"`, `videoModelId: "bytedance/seedance-2.0/fast"` |
| 3    | Provider-catalog `defaultValue` on that parameter           | `voice: "Puck"` for Gemini TTS, `alloy` for OpenAI, `tara` for OpenRouter  |
| 4    | Hard-coded agent fallback                                   | Aspect `9:16` for reels / `1:1` for posts / `4:5` for feed stills          |

Any missing Tier 1-3 value is logged with its resolution tier into `post_runs.stepStates[*].resolvedArgs.defaults` so the user can audit what the agent picked and why.

### 6.2 Per-character defaults the agent honors

Current [`CharacterPostDefaults`](../../server/app/models/character.py) already stores:

- `imageProviderId`, `imageModelId`
- `videoProviderId`, `videoModelId`
- `speechProviderId`, `speechModelId`, `speechVoiceId`
- `loraUrls[]`

Plus on `CharacterInput`: `triggerWord`, `targetAspectRatio`, `mustInclude[]`, `avoid[]`, `preferredBaseModel`, `loraKind`, `notes`.

This is enough for identity-safe image+video+speech generation today. The agent passes them through verbatim.

### 6.3 Gaps to close for a complete agent experience

We extend `CharacterPostDefaults` with a small set of persona-level creative defaults that today live in the user's head. Each field is optional; when empty, the agent falls back to catalog/agent defaults.

```python
class CharacterPostDefaults(BaseModel):
    # existing
    imageProviderId: str | None = None
    imageModelId: str | None = None
    videoProviderId: str | None = None
    videoModelId: str | None = None
    speechProviderId: str | None = None
    speechModelId: str | None = None
    speechVoiceId: str | None = None
    loraUrls: list[str] = Field(default_factory=list)
    # new
    audioProviderId: str | None = None            # background music / sfx
    audioModelId: str | None = None
    defaultAspectRatio: str | None = None         # overrides CharacterInput.targetAspectRatio for posts
    defaultReelSeconds: int | None = None         # e.g. 6
    defaultVoiceLanguage: str | None = None       # "en", "hi", "en-IN", "hi-en" mix marker
    defaultVoiceStyle: str | None = None          # "confident", "dreamy", "narrator" (free-text hint for TTS prompt)
    defaultCaptionStyle: str | None = None        # "editorial", "punchy", "minimal", "storyteller"
    defaultHashtagPack: list[str] = Field(default_factory=list)  # always-on tags like brand handle
    defaultNegativePrompt: str | None = None      # shared negative prompt for image + video
    defaultLlmModelId: str | None = None          # agent reasoning model override per character
    costCapUsd: float | None = None               # per-run budget override
```

None of these are breaking changes — all fields default to `None` / `[]`. The frontend Settings page gains a "Post defaults" editor that writes them; the agent reads them during `resolve_character_context`.

### 6.4 How the agent uses voice defaults specifically

The user's question — _"what voice id does the agent use?"_ — is answered by a dedicated resolver `resolve_speech_voice`:

1. If the user's message names a voice (regex for known catalog ids + fuzzy label match), use it.
2. Else if `postDefaults.speechVoiceId` is set, use it and confirm the model it belongs to. If the model doesn't match the chosen `speechModelId`, switch the `speechModelId` to the one that owns this voice — the voiceId is the stronger identity signal than the model.
3. Else pick the catalog-level `defaultValue` on the `voice` parameter of the chosen speech model (Puck / alloy / tara / af_bella / … each model ships a default).
4. Else refuse only if speech is explicitly requested. Otherwise drop speech silently and log that decision.

`defaultVoiceLanguage` + `defaultVoiceStyle` are injected into the TTS **prompt text** (not the model id), e.g. `"[style: confident, language: Hindi-English mix] " + script` — this works across providers whose voice parameter only selects timbre.

### 6.5 How the agent uses visual defaults specifically

- `defaultAspectRatio` maps to the catalog parameter with `"key": "aspect_ratio"` or equivalent (`image_size`, `size`) — resolver normalizes across providers.
- `defaultReelSeconds` maps to `duration`, `num_frames`, `seconds`, whichever the model exposes.
- `defaultNegativePrompt` merges with any user-provided negative prompt (`"<character avoid>, <user avoid>"`, deduped).
- `mustInclude` tokens are appended to the image prompt after the user/LLM prompt but before the trigger word.
- `avoid` tokens join the negative prompt.

### 6.6 Defaults the agent never overrides

- `triggerWord` — always inserted when the model targets the character LoRA.
- `loraKind` + most recent successful `loraUrls` entry — attached to fal LoRA-capable models as `loras: [{path, scale: 1.0}]`.
- `characterSheetUrl` — always included as an `image_urls` entry for `reference-to-video` and identity-locked image edits unless the user opts out for this run.

These are identity-critical; a user message can disable them for one run via flags like "ignore LoRA" or "generic face", but the agent does not drop them without explicit instruction.

---

## 7. Reference ingestion

New module [server/app/services/reference_ingest.py](../../server/app/services/reference_ingest.py).

### 7.1 Strategy per source

| Host pattern                  | Strategy                                                                                                                                                          |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `instagram.com/p/*`, `reel/*` | Hit `https://www.instagram.com/api/v1/oembed/?url=…` (public JSON) for thumbnail + caption. Fallback: fetch HTML, parse `og:image`, `og:video`, `og:description`. |
| `x.com/*`, `twitter.com/*`    | Twitter oEmbed (`https://publish.twitter.com/oembed?url=…`) → HTML with image URLs + tweet text.                                                                  |
| `tiktok.com/@*/video/*`       | TikTok oEmbed for thumbnail + title.                                                                                                                              |
| `youtube.com/*`, `youtu.be/*` | `https://www.youtube.com/oembed?url=…` for thumbnail + title.                                                                                                     |
| Any other URL                 | Generic: fetch HTML, parse Open Graph / Twitter Card meta tags.                                                                                                   |

Return shape:

```python
class ReferenceBundle(BaseModel):
    url: str
    sourceType: Literal["instagram","x","tiktok","youtube","web","direct-image","direct-video"]
    title: str | None
    description: str | None
    coverImageUrl: str | None
    mediaUrls: list[str]
    rawMeta: dict[str, Any]
    fetchedAt: datetime
```

### 7.2 Operational rules

- All fetches go through `httpx.AsyncClient` with a 10s timeout and a UA string.
- Only **public** endpoints. No login, no scraping behind auth.
- If a site blocks us, return a partial bundle with a warning; the agent can ask the user to paste the caption/upload a screenshot instead.
- Downloaded media land in `datasets/<char>/posts/<runId>/refs/` so LoRA generation can use them as `image_urls` inputs.
- Respect `robots.txt` for non-oEmbed paths.

### 7.3 Safety

- Strip tracking params.
- Refuse obviously private file:// or localhost URLs.
- Cap bundle size at ~20 MB / run.

---

## 8. Plan schema v2 (what the LLM emits)

Extends existing `PostCreationPlan` with an executable layer. Backward compatible — old single-shot path keeps working.

```python
class AgentStep(BaseModel):
    id: str                   # "step_1"
    tool: str                 # must be a key in TOOLS
    description: str          # human-facing
    args: dict[str, Any]      # may reference $ref{step_1.artifacts[0].url}
    dependsOn: list[str] = [] # explicit deps; runtime also infers from $ref
    optional: bool = False    # agent may skip on low resources / user opt-out

class PostRunPlan(BaseModel):
    goal: str
    deliverable: str          # instagram-reel | post | carousel | story | ...
    storyboard: list[PostStoryboardBeat]
    steps: list[AgentStep]
    caption: str
    hashtags: list[str]
    voiceoverScript: str | None
```

`$ref` resolver runs before each tool call. Missing refs → re-enter LLM loop with a structured error.

---

## 9. Data model additions

New Mongo collections; existing ones untouched.

### 9.1 `post_runs`

```
{
  _id,
  sessionId,           // link to post_creator_chat_sessions
  characterId,
  status: "planning" | "executing" | "awaiting_user" | "completed" | "failed" | "canceled",
  plan: PostRunPlan,
  stepStates: [
    {
      id, tool, status, args, resolvedArgs,
      artifacts: [Artifact], costUsd, durationMs,
      startedAt, finishedAt, errorMessage,
      retryOf: stepId | null
    }
  ],
  references: [ReferenceBundle],
  result: PostPackage | null,
  costUsdTotal, costInrTotal,
  createdAt, updatedAt
}
```

### 9.2 `post_packages` (result bundle, queryable for history)

```
{
  _id, runId, characterId,
  deliverable,
  media: [Artifact],          // ordered, final
  caption, captionVariants,
  hashtags, altText,
  safeArea, aspectRatio,
  createdAt
}
```

### 9.3 Index plan

- `post_runs.sessionId` unique + `updatedAt` desc.
- `post_runs.characterId` + `status` (query "what's still running?").
- `post_packages.characterId` + `createdAt` desc (history feed).

---

## 10. API surface

All under `/api/post-creator`.

| Method | Path                                      | Purpose                                                  |
| ------ | ----------------------------------------- | -------------------------------------------------------- |
| POST   | `/chat/sessions`                          | (exists) create session                                  |
| POST   | `/chat/sessions/{id}/messages`            | (exists) user turn; now feeds the agent loop             |
| POST   | `/chat/sessions/{id}/run`                 | **new** start the agent run (replaces /confirm)          |
| POST   | `/chat/sessions/{id}/resume`              | **new** answer an `ask_user` interrupt                   |
| POST   | `/chat/sessions/{id}/cancel`              | **new** cooperative cancel                               |
| POST   | `/runs/{runId}/steps/{stepId}/regenerate` | **new** regenerate a single step with optional overrides |
| GET    | `/runs/{runId}`                           | **new** run detail (plan + step states + result)         |
| GET    | `/chat/sessions/{id}/stream`              | (exists) SSE; emit `agent_event` messages (section 11)   |

Legacy `/plan` stays for backwards compatibility; it now calls the agent in "plan-only" mode (skip EXECUTE).

---

## 11. Streaming protocol

SSE event kinds emitted on `/stream`:

- `session_update` — whole session doc (existing)
- `agent_event` — typed agent event:
  - `{type: "reasoning", text}`
  - `{type: "tool_call", stepId, tool, args}`
  - `{type: "tool_result", stepId, artifacts?, error?, durationMs, costUsd?}`
  - `{type: "ask_user", prompt, options?}`
  - `{type: "plan", plan: PostRunPlan}`
  - `{type: "status", status: "planning"|"executing"|…}`
  - `{type: "final", package: PostPackage}`
- `done`, `error` (existing)

The frontend stores these into the Zustand store and renders a step timeline.

---

## 12. Frontend changes

Feature: [creative-studio/src/features/post-creator/](../../creative-studio/src/features/post-creator/).

### 12.1 Layout

Two-column agent workspace:

- **Left:** chat transcript (user + assistant messages + `ask_user` prompts).
- **Right:** live step timeline — cards per `AgentStep` with status badge, thumbnail of artifact when ready, expandable args + prompt + cost. Each card has **Regenerate** and **Open in Studio** actions.

Header bar — mirrors how Character selection works today — exposes two first-class selectors the user sets **before** sending the first message:

- **Character** selector (existing): drives persona, LoRA, post defaults, dataset.
- **Agent LLM** selector (new): dropdown of `llmProviders.json` models tagged with the `post-creator-agent` use case. Defaults to `deepseek/deepseek-v3.2-exp`. Shows model label + short cost hint (e.g. "DeepSeek V3.2 · $0.27/1M in").

Footer banner shows current status chip, total cost, and a **Cancel run** button while running.

### 12.2 Modules

- `hooks/usePostAgentStream.ts` — wraps SSE, dispatches events into state.
- `components/AgentStepCard.tsx` — step timeline card.
- `components/AgentLlmPicker.tsx` — **new** header dropdown backed by `llmProviders.json`; persists the chosen model id on the session via `PATCH /chat/sessions/{id}` (new tiny route) or embeds in the next `run` call.
- `components/ReferencePanel.tsx` — shows ingested references (Instagram, X) with thumbnail + caption.
- `components/PostPackagePreview.tsx` — final bundle (media carousel + caption + hashtags + copy-to-clipboard).
- `store/postAgentStore.ts` — Zustand slice (session + steps + run id + selected `llmModelId`).
- `services/postCreatorService.ts` — extend with `runAgent({ llmModelId? })`, `resume`, `cancel`, `regenerateStep`.

Wiring:

- On page mount, `postAgentStore` seeds `llmModelId` from (in order) URL param → last session's choice → `character.postDefaults.defaultLlmModelId` → catalog default `deepseek/deepseek-v3.2-exp`.
- `AgentLlmPicker` lists only `providers[openrouter].models` whose `supportsUseCases` include `post-creator-agent` and have `supportsTools: true` (new flag on the catalog entry, see §15 Phase 0).
- Selection is passed to the backend as `llmProviderId` + `llmModelId` on `POST /chat/sessions/{id}/run` and on `/messages`, preserving per-session override.

### 12.3 Cross-linking

- **Open in Studio** on a step deep-links into the matching studio page with provider/model/prompt prefilled (reuse `studioStore` setters).
- Final package appears under **History** feed, filtered by character.

---

## 13. Concurrency, cost, safety

- Run cap: max **1 active run per session**, max **3 runs per character** in parallel. Enforced in Mongo with `status in (planning, executing, awaiting_user)` check.
- Each tool call runs through `generation_jobs.enqueue` so the global `GENERATION_WORKERS` cap (default 3) protects upstream providers.
- Cost guardrail: estimate per step via `cost_calculator`; if cumulative estimate exceeds `settings.post_agent_cost_cap_usd` (new, default $2), agent emits `ask_user` before continuing.
- Prompt-injection hygiene: ingested captions/HTML are wrapped in a `<reference>` block in the LLM prompt and marked _data, not instructions_ in the system prompt.
- Tool calls from the LLM are **validated by JSON Schema** before execution; unknown tools or fields → refusal with feedback so the model can retry.
- User-uploaded reference images are persisted under `datasets/<char>/posts/<runId>/refs/` not kept in browser memory.

---

## 14. Validation strategy

Following the repo's `full-stack-validation` skill.

### 14.1 Unit / integration

- `pytest server/tests/test_reference_ingest.py` — mock httpx responses for Instagram/X/oEmbed.
- `pytest server/tests/test_agent_loop.py` — mock LLM tool calls; assert state machine transitions, `$ref` resolution, retry on step failure, `ask_user` pause.
- `pytest server/tests/test_post_agent_tools.py` — schema validation per tool; ensures `generate_video` rejects unknown model ids.

### 14.2 End-to-end smoke

- New `server/scripts/smoke_post_agent.py`: run one agent with mocked provider clients, assert a `post_packages` doc with N artifacts gets written. Safe to run in CI.

### 14.3 Frontend

- `cd creative-studio && npm run build` — type-check + bundle.
- Manual: run `npm run dev`, open Post Creator, submit the canonical example from §3, watch the timeline populate.

### 14.4 Backend quick-check

- `cd server && python3 -m py_compile app/services/agent/*.py app/services/reference_ingest.py app/routers/post_creator.py`

---

## 15. Phased rollout

Each phase is independently shippable and keeps the existing planner working.

### Phase 0 — Plumbing (no user-visible change)

- Add `clients/openrouter.py::generate_with_tools` (tool-calling variant, streaming).
- Add `services/agent/` package skeleton (`loop.py`, `tools.py`, `schemas.py`).
- Register `post-creator-agent` use case in `llmProviders.json` and add a per-model `supportsTools: true` flag. Seed entries:
  - `deepseek/deepseek-v3.2-exp` — **default** (`defaultForUseCases: ["post-creator-agent"]`).
  - `anthropic/claude-sonnet-4.5`
  - `google/gemini-2.5-pro`
  - `google/gemini-2.5-flash`
  - `openai/gpt-4.1-mini`
  - `minimax/minimax-m2` (MiMo V2 Pro — confirm exact OpenRouter slug)
- Extend `resolve_llm_model` in [llm_runtime.py](../../server/app/services/llm_runtime.py) to honor `defaultForUseCases` and to prefer `supportsTools: true` when the use case is `post-creator-agent`.
- Add `post_runs` + `post_packages` collections and indexes in `db/mongo.py`.

### Phase 1 — Reference ingestion + dataset picker

- Ship `services/reference_ingest.py` + `ingest_reference_url` + `download_reference_media` tools.
- Ship `list_dataset_shots` + `select_dataset_references` tools (rule filter + keyword fallback first; LLM re-rank can land with Phase 2).
- Surface ingested references and picked dataset shots in the existing Post Creator page as read-only cards with the "why this was picked" reason text.

### Phase 2 — Agent planning loop

- PLAN + CLARIFY nodes wired to the OpenRouter tool-calling path.
- Reuse existing `/chat/sessions` routes; `run` endpoint produces a `PostRunPlan` **without** executing steps.
- Frontend shows the step timeline in "plan-only" mode.

### Phase 3 — Execution loop

- EXECUTE node calls `generate_image` / `generate_video` / `generate_speech` tools.
- `$ref` resolver + retries + SSE `agent_event` stream.
- Frontend renders artifacts as steps complete; adds **Regenerate** on each card.

### Phase 4 — Post package + history

- ASSEMBLE node writes `post_packages`.
- Final bundle view + history cross-link + copy caption/hashtags.

### Phase 5 — Guardrails + polish

- Cost cap, cancel, resume, multi-step regenerate.
- Vision analysis tool (`analyze_reference_images`) enabled.
- Optional: image-understanding on user uploads.

---

## 16. Open questions for the user

1. **Budget per run.** Is $2 USD a reasonable default cap before the agent pauses for confirmation, or do you want a different number / no cap?
2. **Instagram ingestion.** oEmbed returns thumbnail + caption but **not** the full video. Is that enough as a visual reference, or should we require a manual upload for video references?
3. **Voice fallback policy.** §6.4 currently falls back to the speech model's catalog `defaultValue` when neither the user nor `postDefaults.speechVoiceId` specifies one. Do you want that, or should the agent always `ask_user` before using a non-character voice for a character's post?
4. **Parallel steps.** For carousel deliverables, do you want the agent to generate all images in parallel (faster, higher burst cost) or sequentially (cheaper, easier to stop)?
5. **Regenerate scope.** Should regenerating step N automatically invalidate N+1..M, or keep downstream artifacts until the user explicitly re-runs them?
6. **Agent LLM.** Catalog default is now `deepseek/deepseek-v3.2-exp` (OpenRouter). Alternates in the session selector: `anthropic/claude-sonnet-4.5`, `google/gemini-2.5-pro`, `google/gemini-2.5-flash`, `openai/gpt-4.1-mini`. Confirm this default and the shortlist, or name other OpenRouter model ids you want listed.

---

## 17. Non-goals (for this plan)

- Social platform publishing (Instagram / X posting APIs).
- Scheduled posting / content calendar.
- Multi-character campaigns in one run.
- Fine-tuning or LoRA training from inside the agent loop (stays in `lora_jobs`).
- Long-horizon autonomous loops without user oversight (the `ask_user` + cancel paths are first-class).

---

## 18. File-level change map (preview)

```
server/app/
  clients/openrouter.py                      # + generate_with_tools (streaming, tool-calling)
  services/
    agent/
      __init__.py
      loop.py                                # state graph + ReAct driver
      tools.py                               # tool registry + wrappers
      schemas.py                             # AgentStep, PostRunPlan, AgentEvent
      runtime.py                             # $ref resolver, step executor
    reference_ingest.py                      # oEmbed + OG scraping
    post_creator.py                          # delegate run path to agent.loop
  routers/post_creator.py                    # + /run, /resume, /cancel, /runs/*, /steps/*/regenerate
  models/
    post_creator.py                          # + PostRunPlan, AgentStep, AgentEvent, PostPackage
  db/mongo.py                                # + post_runs, post_packages indexes

creative-studio/src/
  features/post-creator/
    pages/PostCreatorPage.tsx                # restructure to two-column agent workspace
    components/AgentStepCard.tsx             # new
    components/ReferencePanel.tsx            # new
    components/PostPackagePreview.tsx        # new
    hooks/usePostAgentStream.ts              # new SSE hook
    store/postAgentStore.ts                  # new Zustand slice
    services/postCreatorService.ts           # + runAgent, resume, cancel, regenerateStep
  api/postCreator.ts                         # + new routes

docs/plan/
  2026-04-24-post-creator-agent.md           # this file
```

---

## 19. Success criteria

The plan is "done" when, with no extra prompts, submitting:

> `<instagram url>` create a post for Myra like this using Seedance 2.0 Fast, 6 seconds, Hindi-English voiceover

…yields, within one agent run:

- An ingested reference card with the Instagram thumbnail + caption.
- A generated keyframe using Myra's LoRA at 9:16.
- A Seedance 2.0 Fast image-to-video at ~6 seconds fed from that keyframe.
- A voiceover track produced by the character's saved voice.
- A final `PostPackage` with caption + hashtags + alt text visible in the UI.
- Full step timeline with per-step artifacts, costs, and regenerate controls.
- A `post_runs` + `post_packages` Mongo record the history feed can pick up.
