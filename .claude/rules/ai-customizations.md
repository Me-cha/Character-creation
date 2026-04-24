---
paths:
  - "AGENTS.md"
  - "**/AGENTS.md"
  - "CLAUDE.md"
  - "**/CLAUDE.md"
  - "**/llms.txt"
  - ".github/**/*"
  - ".claude/**/*"
  - ".vscode/settings.json"
---

# AI Customization Rules

- Use root `AGENTS.md` for repo-wide rules, folder roots for area-specific guidance, and skills for multi-step workflows.
- Keep `CLAUDE.md` files thin and import nearby `AGENTS.md` files instead of duplicating shared rules.
- Update `llms.txt` routing docs whenever you add, remove, or rename AI-facing files.
- Prefer one concern per instructions or rules file, with narrow path scopes.
