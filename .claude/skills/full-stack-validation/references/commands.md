# Validation Commands

## Frontend

- Build: `cd creative-studio && npm run build`
- TypeScript check: `cd creative-studio && npm run lint`

## Backend

- Targeted compile: `cd server && python3 -m py_compile <touched files>`
- Local API: `cd server && ./run.sh`

## Dataset and LoRA

- Seed local state: `cd server && python3 -m scripts.seed_local`
- Verify disk paths under `datasets/` and payload URLs returned by the dataset routes.

## Structured docs and settings

- Validate `.vscode/settings.json` with the editor diagnostics or JSON errors.
- Confirm prompt and skill frontmatter still has the right names, descriptions, and scopes.
