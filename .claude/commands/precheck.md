---
description: Run the Rutamigo pre-completion checklist (build, lint, tests, conventions)
allowed-tools: Bash, Read, Grep, Glob
---

Run the pre-completion checklist against the working tree and report a pass/fail table. Nothing
is complete until the build passes.

1. `git status --short` and `git diff --stat` — list what changed.
2. `npm run build` — **hard gate**. Fix errors found here.
3. `npm run lint`.
4. `npm test` (or the affected workspace: `-w backend` / `-w web` / `-w webadmin`).
5. Convention review of the diff:
   - New API route in the right tier with `withAuth` / `withAdmin`, `ok()`/`fail()` envelope?
   - Parameterized SQL only, ownership from `request.userId`, no internals in errors?
   - `apps/webadmin` only calls `/api/webadmin/*`; web public pages only `/api/public/*`,
     private pages only `/api/private/*`?
   - Design tokens only (no hex), accessible labels, targets ≥ 44px?
   - English URL paths, every string in both `es.json` and `en.json`?
   - Tests added for new endpoints/components/logic?
   - Docs under `/docs/<category>/`, one file per feature, indexed in `docs/README.md`?
   - No stray `console.log`, no unjustified `any`, no secrets committed?
6. Report each item as pass / fail / n.a. with the failing output, then list what is left.
