---
name: "ui-ux-pro-max"
description: "Run the curated UI/UX design-system workflow bundled in this repo. Use for landing pages, dashboards, feature redesigns, or stronger visual direction work."
argument-hint: "product, industry, keywords, and optional stack"
agent: "agent"
tools: [read, search, execute]
---

Use the bundled UI/UX workflow in [PROMPT.md](./ui-ux-pro-max/PROMPT.md) and its data/scripts directory.

1. Read the workflow document before acting.
2. Treat its `python3 .../search.py ...` commands as the source of truth for design-system generation.
3. Combine that workflow with [AGENTS.md](../../AGENTS.md) and [frontend instructions](../instructions/frontend.instructions.md) instead of inventing a new design process.
4. If you implement UI changes, validate them with `cd creative-studio && npm run build`.
