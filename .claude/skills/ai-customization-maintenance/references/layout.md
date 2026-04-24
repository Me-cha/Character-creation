# AI Customization Layout

## Always-on

- `AGENTS.md` at the repo root for shared cross-agent guidance.
- Folder-root `AGENTS.md` files for progressive disclosure in `server/` and `creative-studio/`.
- `CLAUDE.md` files import nearby `AGENTS.md` files instead of duplicating them.

## Path-scoped

- `.github/instructions/*.instructions.md` for VS Code file-based instructions.
- `.claude/rules/*.md` for Claude path-scoped rules.

## On-demand

- `.claude/skills/<name>/SKILL.md` for repeatable workflows with references.
- `.github/prompts/*.prompt.md` for single-task slash commands.

## Routing

- Root and folder `llms.txt` files point models to the smallest useful entrypoints.
