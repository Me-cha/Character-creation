---
name: full-stack-validation
description: "Use after frontend, backend, dataset, or shared-doc changes to run the narrowest useful validation loop and report what actually passed."
argument-hint: "changed files or feature slice"
---

# Full Stack Validation

## When to Use

- After changes that touch more than one surface.
- Before closing a task with user-visible behavior changes.
- When docs, settings, and code changed together and need a clean final pass.

## Procedure

1. Map the changed files to surfaces using [commands](./references/commands.md).
2. Run the narrowest useful checks first.
3. If only docs or settings changed, validate structured files (`json`, frontmatter) and link targets.
4. If backend code changed, run targeted `py_compile`.
5. If frontend code changed, run the build and lint checks.
6. If dataset or job behavior changed, run a seed, backfill, or focused payload check.

## Output

- Checks run.
- Pass or fail status.
- Any remaining manual verification still needed.
