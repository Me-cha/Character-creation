---
name: ai-customization-maintenance
description: "Use for AGENTS.md, CLAUDE.md, llms.txt, prompt files, instructions, rules, or skills. Keeps always-on files minimal, preserves progressive disclosure, and syncs VS Code plus Claude surfaces."
argument-hint: "repo change, new workflow, or AI customization to add"
---

# AI Customization Maintenance

## When to Use

- Repo structure changed and AI-facing docs need to catch up.
- New prompts, skills, or rules need to be added without bloating always-on files.
- VS Code and Claude configuration drifted apart.

## Procedure

1. Read [layout](./references/layout.md), [root map](../../../llms.txt), and [AI customization instructions](../../../.github/instructions/ai-customizations.instructions.md).
2. Keep repo-wide rules in root `AGENTS.md`; keep `CLAUDE.md` files thin and import nearby `AGENTS.md` files.
3. Put path-specific conventions in `.github/instructions/` and `.claude/rules/`.
4. Put repeatable workflows in `.claude/skills/` and single-task slash commands in `.github/prompts/*.prompt.md`.
5. Update the relevant `llms.txt` files so new surfaces are discoverable.
6. Validate settings, frontmatter, and links before finishing.

## Output

- Which AI surfaces changed.
- Why each change belongs in a root file, rule, skill, or prompt.
- What was validated.
