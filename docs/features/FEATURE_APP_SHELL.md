# App shell and shared UX (web)

The private area's chrome (header, mobile tab bar, subheader and subfooter slots), the
unsaved-changes guard and the list toolkit every future list uses (meetups, groups, people,
routes). Ported from Bicicita's `PrivateLayout` / `ListGrid` / `usePagedList`, with its known
defects fixed (see the end).

## Layout

```
┌ PrivateHeader (sticky, z-header, h-header) ─ logo · desktop nav (lg+) · bell · sign out ┐
├ SubheaderOutlet (sticky top-header, z-subheader) ← <PageSubheader> / <DetailSubheader>  ┤
│ <main> page … (pb-shell-bottom: clears tab bar + subfooter)                              │
├ SubfooterOutlet (fixed bottom-nav-offset, z-subfooter) ← <PageSubfooter>                 ┤
└ BottomTabBar (fixed bottom-0, z-nav, h-bottom-nav, below lg only)                        ┘
```

- `PrivateShell` (`components/layout/PrivateShell.tsx`) = account guard + providers
  (`ShellBadgesProvider`, `ShellSlotsProvider`, `UnsavedChangesProvider`) + `ShellFrame`.
- Tabs (`components/layout/private-nav.tsx`, `PRIVATE_NAV`): Explore `/private`, Meetups
  `/private/meetups`, Groups `/private/groups`, Chat `/private/chat`, Profile `/private/profile`.
  Explore is active only on `/private` itself; the rest also on nested pages. Active links get
  `aria-current="page"`. The same list renders as the desktop header nav from `lg` up.
- Every tab is a real page now (Explore, Meetups, Groups, Chat, Profile); the `ComingSoon` placeholder was removed with the chat block.

### Layout variables (`packages/ui/src/theme.css`)

| Variable | Value | Utility |
|---|---|---|
| `--ra-header-h` | 3.5rem | `h-header`, `top-header` |
| `--ra-subheader-h` | 3.5rem | `h-subheader` |
| `--ra-safe-bottom` | `env(safe-area-inset-bottom, 0px)` | — |
| `--ra-bottom-nav-h` | `3.5rem + safe area` | `h-bottom-nav` |
| `--ra-subfooter-h` | 4.5rem | `min-h-subfooter` |
| `--ra-nav-offset` | tab bar height; **0** from `lg` and while the keyboard is open | `bottom-nav-offset` |
| `--ra-sticky-top` | header (+ subheader when filled) | `top-sticky` |
| `--ra-shell-bottom` | nav offset (+ subfooter when filled) + 1rem | `pb-shell-bottom` |

The shell root carries `data-ra-shell` plus `data-ra-subheader` / `data-ra-subfooter` while a
page fills those slots; theme.css recomputes `--ra-sticky-top` and `--ra-shell-bottom` from them.
**Never hard-code px offsets**: anything sticky inside a page uses `top-sticky` (see `FilterPanel`).

### Virtual keyboard

`useVirtualKeyboard()` (mounted by the shell) toggles `html.ra-keyboard-open` when a text field
has focus and `visualViewport` is > 150px shorter than the window (`lib/keyboard.ts`). Then the tab
bar (`[data-ra-bottom-nav]`) is hidden and `--ra-nav-offset` becomes 0, so the subfooter drops
to the bottom edge.

### z-index scale

`z-subheader` (20) < `z-header` (30) < `z-subfooter` (35) < `z-nav` (40) < `z-overlay` (50) <
`z-dialog` (60) < `z-toast` (70). `ConfirmDialog` / `InfoDialog` use `z-overlay` + `z-dialog`, so
they always cover the tab bar; the Toaster gets `--ra-z-toast`. Do not use raw `z-50` / `z-[9999]`.

## Slots

```tsx
import { PageSubfooter, PageSubheader } from '@/components/layout/ShellSlots';

<PageSubfooter>
  <Button type="submit" form="my-form" variant="sun">Guardar</Button>
</PageSubfooter>
```

- `<PageSubheader>` / `<PageSubfooter>` portal into the shell outlets, so pages never re-render
  the layout. Outside a shell (onboarding, tests) they render in place.
- `<DetailSubheader title backFallbackHref? backLabel? actions? />` = sticky back + title +
  actions in the subheader slot. Style actions with `detailSubheaderAction`.
- `PrivateShell` also accepts static `subheader` / `subfooter` props.

## Badges

`ShellBadgesContext`: `{ badges: { chat, friendRequests, notifications }, setBadges(patch) }`
(`useShellBadges()`). Chat → Chat tab, friendRequests → Profile tab, notifications → header bell.
All 0 for now; the realtime block will call `setBadges`. Shown as `1…9`, then `9+`
(`formatBadgeCount`), with a screen-reader phrase (`private.nav.unread`).

## Unsaved-changes guard

```tsx
const saved = useMemo(() => formSnapshot(valuesOf(profile)), [profile]);
useUnsavedChanges(formSnapshot(current) !== saved);
const router = useGuardedRouter(); // push / replace / back ask first while dirty
```

`UnsavedChangesProvider` (private shell and onboarding layout) intercepts, while any registered
form is dirty:

1. **In-app links**: document `click` listener in the capture phase (runs before Next's `Link`):
   same origin, left button, no modifier keys, no `target` other than `_self`, no `download`, not
   just a `#hash` change. Opt out with `data-skip-unsaved-guard`.
2. **Programmatic navigation**: `useGuardedRouter()` (same API as `useRouter`). `BackButton` and
   `DetailSubheader` use it. The private header's sign-out goes through `confirmNavigation`.
3. **Browser back**: when the form gets dirty a duplicate "sentinel" history entry is pushed
   (keeping Next's state). Back pops it → dialog → *leave* goes back for real, *stay* re-pushes it.
   A forward navigation from the sentinel **replaces** it, so history keeps one entry per page; a
   back after saving skips the stale sentinel automatically.
4. **Reload / close tab / external links**: `beforeunload` (browser's own prompt).

Dialog texts: `common.unsavedChanges.{title,description,leave,stay}`. For custom flows use
`useUnsavedChangesGuard()?.confirmNavigation(leave)`.

Applied to the profile settings page (sports editor included); its Save button moved to the
subfooter. After saving, the form takes the server's values, so it is clean again.

## Lists

```tsx
const filters = useUrlFilters(SPORT_FILTER_DEFAULTS); // page needs <Suspense>
const list = usePagedList<MeetupSummary>('/api/private/meetups', filters.applied);

if (list.status === 'loading') return <ListSkeleton />;
if (list.status === 'error') return <ListErrorState onRetry={list.retry} />;
if (!list.items.length) return <ListEmptyState icon={<CalendarDays />} title={…} />;
return (
  <ListGrid label={t('title')} hasMore={list.hasMore} loadingMore={list.loadingMore}
    onLoadMore={list.loadMore} loadMoreError={list.loadMoreError} onRetry={list.retry}>
    {list.items.map((m) => <ListCardShell key={m.id} href={…} title={m.title} … />)}
  </ListGrid>
);
```

- **`usePagedList(path, params | null, { pageSize })`**: keyset pages `CursorPage<T>` =
  `{ items, nextCursor }` (`@rutamigo/config`). Sends `?limit=` and then `?cursor=<nextCursor>`.
  The tier comes from the path (`/api/public/…` → `publicApi`, `/api/private/…` → `privateApi`).
  Keeps `error` (first page) and `loadMoreError` (later pages, items stay) for Retry UIs; drops
  stale responses (request id) when params change or on reload; `null` params = idle.
- **`ListGrid`**: `<ul>` grid (1/2/3 columns); infinite scroll with a `useInView` sentinel
  (400px early) plus a "Load more" button fallback; an inline retry replaces both after an error.
- **`ListCardShell`**: the single card for every list — `thumbnail` (+ `thumbnailClassName` for
  sport tints), `meta`, `title`, `subtitle`, `aside`, `action` (outside the link; use
  `ListCardAction`, 44px), `footer` (stretched link under it), `highlighted`. Add slots instead of
  forking it.
- **`ListEmptyState`**, **`ListErrorState`**, **`ListSkeleton`**, **`LoadMoreButton`**.
- **`useUrlFilters(defaults)`**: `applied` (from the URL, what the list fetches) vs `draft` (what
  `FilterPanel` edits); `apply`, `cancel`, `clear`, `removeKey`, `hasApplied`, `hasDraft`. Default
  values stay out of the URL, other params are kept, `cursor` is dropped on apply.
- **`FilterPanel`**: sticky (`top-sticky`) search form; Enter = search, Escape = cancel.
- **`SportFilterFields`**: sport, discipline (of that sport), level and town (`MunicipalityPicker`,
  resolved from the id in the URL). Defaults: `SPORT_FILTER_DEFAULTS`.

## Bicicita defects fixed

| Bicicita | Rutamigo |
|---|---|
| Subfooter at `bottom-[72px]`, ignored the safe area; magic paddings | CSS variables with `env(safe-area-inset-bottom)` |
| Tab bar `z-index: 9999` covered dialogs | z scale; dialogs above the nav |
| No `aria-current`, no badges | `aria-current="page"`, badge per tab + bell |
| Guard only on `beforeunload` | Links, router, browser back and unload |
| `usePagedList` swallowed errors, offset paging | Cursor pages, error state + retry, stale drop |
| Many card variants | One `ListCardShell` |

## Files

`apps/web/src/components/layout/{PrivateShell,PrivateHeader,BottomTabBar,ShellSlots,private-nav}.tsx`,
`contexts/{ShellBadgesContext,UnsavedChangesContext}.tsx`,
`hooks/{useUnsavedChanges,useGuardedRouter,usePagedList,useInView,useUrlFilters,useVirtualKeyboard}.ts`,
`components/ui/{ListGrid,ListCardShell,DetailSubheader,BackButton,FilterPanel}.tsx`,
`components/filters/SportFilterFields.tsx`, `lib/{formSnapshot,keyboard,badges}.ts`.
Tests: `src/__tests__/{app-shell,unsaved-changes,paged-list,lists,shell-utils}.test.ts(x)`.
