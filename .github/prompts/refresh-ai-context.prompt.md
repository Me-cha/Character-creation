---
name: "refresh-ai-context"
description: "Refresh AGENTS.md, CLAUDE.md, llms.txt, instructions, rules, or skills after repo structure or workflow changes."
argument-hint: "what changed in the repo or workflow"
agent: "agent"
tools: [read, search, edit, todo]
---

Update this repository's AI customization surface with minimal, linked, cross-tool changes.

1. Read [AGENTS.md](../../AGENTS.md), [CLAUDE.md](../../CLAUDE.md), [llms.txt](../../llms.txt), and [AI customization instructions](../instructions/ai-customizations.instructions.md).
2. Change only the affected files.
3. Preserve progressive disclosure:
   - root files stay short
   - folder-root files explain local structure
   - rules and instructions stay path-scoped
   - skills hold multi-step workflows
4. Keep VS Code and Claude surfaces aligned without duplicating large blocks.
5. Validate frontmatter, settings, and links.

Expected output:

- concise summary of what changed
- files updated
- validation performed
