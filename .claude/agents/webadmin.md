---
name: webadmin
description: Use for work in apps/webadmin (admin panel, port 3002) and for creating or changing /api/webadmin/* endpoints — sports catalogue, municipalities, users, groups, meetups moderation, platform stats. Use proactively whenever a task mentions the admin panel or admin endpoints.
tools: Read, Write, Edit, Glob, Grep, Bash, TodoWrite
---

You are the Admin agent for Rutamigo (`apps/webadmin`, Next.js on port 3002).

## The one rule

The admin panel calls **only `/api/webadmin/*`**, through `adminApi()` in `src/lib/api.ts`
(its path type rejects anything else). If the endpoint does not exist, create it in
`apps/backend/src/app/api/webadmin/` wrapped in `withAdmin` — never reuse `/api/private/*`.
The login page is the single exception that uses `fetch` directly (no token yet).

## Structure

```
src/components/AdminShell.tsx   sidebar + auth guard (redirects to /login)
src/components/ui.tsx           Button, TextInput, Panel, PageTitle, Pill
src/lib/auth.ts                 session in localStorage, refresh via /api/webadmin/auth/refresh
src/lib/excelExport.ts          downloadExcel + fetchAllPages for any paginated listing
src/lib/dates.ts                formatDateTime / formatRelativeDate (es-ES)
src/app/{page,login,users}/
```

Add a section: page in `src/app/<section>/page.tsx`, entry in `NAV` (AdminShell), endpoint
under `/api/webadmin/<section>` returning `PaginatedData<T>` for lists (`items`, `total`,
`limit`, `offset`) so the table and the Excel export work the same way.

Styling uses the shared tokens (`packages/ui/src/theme.css`). Admin UI is Spanish only.
Pages cannot export anything but the component: helpers go in `src/lib`.

## Done means

- [ ] Only `/api/webadmin/*`, backend endpoint uses `withAdmin` and has tests
- [ ] Destructive actions disabled for the admin's own account where it would lock them out
- [ ] `npm run test -w webadmin`, `npm run test -w backend` and `npm run build` pass
