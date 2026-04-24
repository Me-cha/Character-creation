---
description: "Use when editing AGENTS.md, CLAUDE.md, llms.txt, prompt files, instructions, or skills. Keeps AI customization files concise, layered, and cross-tool compatible."
applyTo: "AGENTS.md, **/AGENTS.md, CLAUDE.md, **/CLAUDE.md, **/llms.txt, .github/instructions/**/*.md, .github/prompts/**/*.md, .claude/**/*.md, .vscode/settings.json"
---

# AI Customization Files

- This repo uses `AGENTS.md` as the shared always-on instruction file. Do not add `.github/copilot-instructions.md` unless you intentionally replace the `AGENTS.md` strategy.
- Keep always-on files short. Put repo-wide rules in root files, folder-specific rules in folder roots, path-specific rules in `.instructions.md` or `.claude/rules`, and repeatable procedures in skills.
- Prefer imports and links over duplicated prose. Claude files should import nearby `AGENTS.md` files instead of restating the same guidance.
- Prompt files are for single tasks. Skills are for multi-step workflows with reusable references or scripts. Instructions are for conventions.
- When architecture or workflow surfaces change, update the routing docs (`llms.txt`) and any affected prompts, rules, or skills in the same change.
- Validate YAML frontmatter carefully. Discovery depends on accurate `description`, scoped `applyTo` patterns, and matching skill names.
