---
description: Create a web component following the design system, i18n and testing conventions
argument-hint: <ComponentName> — what it does / where it is used
---

Create the web component: **$ARGUMENTS**

Use the `frontend-web` agent's conventions (`.claude/agents/frontend-web.md`) and
`docs/guides/DESIGN_SYSTEM.md`.

1. **Search first.** Look in `apps/web/src/components/ui/` (Button, Field, Card, Notice, Badge,
   EmptyState, PageHeader, Avatar, Switch, SegmentedControl, Logo) and the rest of
   `apps/web/src/components/`. If something close exists, propose extending it and wait for a decision.
2. Placement: used in 2+ places → `components/<category>/`; used once → colocate with the page.
3. Write `ComponentName.tsx` with a typed props interface. Style with Tailwind using the design
   tokens only (`bg-primary`, `text-muted-foreground`, `bg-accent-soft`, `rounded-lg`,
   `shadow-card`, `font-heading`, `tabular`) — no hex, no arbitrary colours. Mobile first.
4. Every visible string through `useTranslations`, added to both `messages/es.json` and `en.json`.
5. Accessibility: semantic elements, labels on every control, icon-only buttons have `aria-label`,
   targets ≥ 44px, visible focus, works in dark mode.
6. Test in `apps/web/src/__tests__/` with Testing Library: render, interaction, edge case,
   accessible queries (role/label).
7. Run `npm run test -w web` and `npm run build`, then report results. Add the component to the
   inventory in `docs/guides/DESIGN_SYSTEM.md`.
