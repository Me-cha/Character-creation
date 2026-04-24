# Post Creator Service Plan

## Goal

Create a character-aware post creation workflow that can turn a loose request into a usable content package for stills, reels, captions, and voice-led posts.

## Implemented In This Slice

- Added a backend post planner at `/api/post-creator/plan`.
- The planner reads the selected character persona from Mongo and includes the latest dataset context when present.
- The planner accepts a direct task, deliverable type, target image/video/speech model choices, reference URLs, selected dataset or character-sheet asset URLs, uploaded reference image names, LoRA URLs, and reference notes.
- The planner returns a structured plan with:
  - inferred user intent
  - recommended format
  - concept title and creative direction
  - caption and hashtags
  - optional voiceover script
  - storyboard beats
  - generation-ready asset prompts
  - production checklist and next actions
- Added a dedicated `Post Creator` page in the frontend with a dark-mode editorial layout for collecting the brief and rendering the plan.
- The page now supports saved character defaults for:
  - image provider and model
  - video provider and model
  - speech provider, model, and voice id
  - custom LoRA URLs
- The page can now pull character-aware references from:
  - the latest character sheet
  - latest dataset shots
  - latest succeeded LoRA job URL
  - custom manual LoRA URLs
- The page explicitly explains that it is a planning step, not final media generation.

## Known Limits In This First Version

- Uploaded images are currently used as planning context only through their presence, filenames, and user notes; the planner does not yet run visual analysis on them.
- The output is a production plan, not a one-click end-to-end generation job.
- Visual target selectors influence planning only right now; the page does not yet trigger the chosen reel/image/speech model directly.
- Asset prompts are generation-ready, but the UI does not yet push them directly into the image, video, audio, or speech workflows.
- There is no publishing scheduler or social platform connector yet.

## Recommended Next Phases

### 1. Reference Ingestion Layer

- Add a normalized `post_references` model with source type: `url`, `upload`, `dataset-shot`, `history-artifact`.
- Persist uploaded reference files under the character workspace instead of keeping them browser-local.
- Add optional image understanding so the agent can extract wardrobe, color palette, shot style, and composition notes from uploaded references.

### 2. Multi-Step Agent Runtime

- Break the planner into explicit stages:
  1. intent classification
  2. character-context resolution
  3. reference analysis
  4. content-angle ideation
  5. asset-pack planning
  6. final prompt assembly
- Save stage outputs so the user can inspect why a concept was chosen.
- Add retries and model fallbacks per stage rather than treating planning as one opaque call.

### 3. Asset Generation Orchestration

- Add `Create Assets` actions from the plan result.
- Map each `assetPrompt` directly into existing image, video, audio, and speech generation requests.
- Preserve cross-asset consistency by carrying forward:
  - character id
  - chosen voice model
  - approved reference bundle
  - fixed visual direction tokens
- Store generated outputs under a `post_runs` collection with links to output artifacts.

### 4. Review And Approval Loop

- Add draft statuses: `planned`, `generating`, `review`, `approved`, `published`.
- Let the user regenerate a single shot, caption, or voiceover without discarding the full plan.
- Add side-by-side comparison between reference inputs, plan beats, and generated outputs.

### 5. Publishing Pack

- Add export bundles by channel:
  - Instagram reel package
  - carousel package
  - single-image package
  - story sequence package
- Include caption variants, CTA variants, safe-area notes, and aspect-ratio checks.
- Add publish metadata: best-posting window, cover-frame recommendation, alt text, and content warnings when needed.

## Suggested Data Additions

- `post_creator_plans`
  - request payload
  - character snapshot
  - resolved references
  - plan JSON
  - status
- `post_creator_runs`
  - plan id
  - generated artifacts
  - review state
  - publish metadata
- `post_references`
  - character id
  - source type
  - path or URL
  - extracted tags

## UX Follow-Ups

- Add a character media timeline so generated post drafts sit next to earlier history artifacts.
- Add quick-start presets such as `launch teaser`, `daily reel`, `mood board post`, and `voice intro`.
- Add direct links from a plan card into the existing generation tools with the prompt prefilled.
- Add reusable content arcs so a user can plan a week of posts from one campaign idea.
