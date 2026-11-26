---
description: Scaffold a new backend API endpoint in the correct auth tier, with tests
argument-hint: <method> <path> — e.g. POST /api/private/messages
---

Create the API endpoint: **$ARGUMENTS**

Use the `backend-api` agent's conventions (`.claude/agents/backend-api.md`).

1. Confirm the auth tier from the path (`public` → no middleware, `private` → `withAuth`,
   `webadmin` → `withAdmin`) and say why it's right. If the tier looks wrong for what the
   endpoint does, say so before writing code.
2. Check whether a similar route already exists under `apps/backend/src/app/api/` and reuse its
   shape and helpers.
3. Create `apps/backend/src/app/api/<tier>/<resource>/route.ts` — input validation first,
   parameterized queries, `ok()` / `fail()` envelope from `@/lib/api-response`, `console.error`
   plus a non-leaky message in the catch. Shared request/response types in `packages/config/src/types.ts`.
4. If it needs a new table or column, create a migration
   (`npm run migrate:create -w backend -- <name>`) with a working `down`.
5. Write tests in `apps/backend/src/__tests__/unit/api/<resource>.test.ts` (helpers in `src/__tests__/helpers.ts`): success, error codes,
   edge cases, ownership taken from the token.
6. Run `npm run test:unit -w backend` and `npm run build`, then report results.
7. Add the route to the endpoint inventory in `docs/architecture/ARCHITECTURE.md`.
