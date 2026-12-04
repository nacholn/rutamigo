# App shell and shared UX (web)

The private area's chrome (header, mobile tab bar, subheader and subfooter slots), the
unsaved-changes guard and the list toolkit every future list uses (meetups, groups, people,
routes). Ported from Bicicita's `PrivateLayout` / `ListGrid` / `usePagedList`, with its known
defects fixed (see the end).

## Layout

```
┌ PrivateHeader (sticky, z-header, h-header) ─ logo · desktop nav (lg+) · chat · bell     ┐
├ SubheaderOutlet (sticky top-header, z-subheader) ← <PageSubheader> / <DetailSubheader>  ┤
│ <main> page … (pb-shell-bottom: clears tab bar + subfooter)                              │
├ SubfooterOutlet (fixed bottom-nav-offset, z-subfooter) ← <PageSubfooter>                 ┤
└ BottomTabBar (fixed bottom-0, z-nav, h-bottom-nav, below lg only)                        ┘
```

- `PrivateShell` (`components/layout/PrivateShell.tsx`) = account guard + providers
  (`ShellBadgesProvider`, `ShellSlotsProvider`, `UnsavedChangesProvider`) + `ShellFrame`.
- Tabs (`components/layout/private-nav.tsx`, `PRIVATE_NAV`), Strava style:
  **Home** `/private` · **Explore** `/private/explore` · **(+) Create** · **Groups**
  `/private/groups` · **You** `/private/profile`. Chat and notifications are not tabs: they live
  in the header (see below).
- `isNavActive(pathname, locale, item, ownUserId?)`: Home is active only on `/private` itself;
  the rest also on nested pages and on their `also` sections — Explore on `/private/people`,
  `/private/routes`, `/private/rankings` and `/private/meetups` (simple prefixes, meetup details
  included); You on `/private/contacts`, `/private/settings` and, given `ownUserId`, your own
  `/private/users/<id>`. `create` has `path: null` (`navHref()` → null) and is never active.
  Active links get `aria-current="page"`.

### Bottom tab bar (`BottomTabBar`, below `lg`)

- Five equal columns (`grid-cols-5`, 56 px + safe area), icon (24 px) + label (11 px).
- The middle column is a raised round **(+)** button (`size-14`, `bg-gradient-route`,
  `text-paper`, `ring-4 ring-card`, `-mt-4` above the bar): `aria-label` "Crear",
  `aria-haspopup="dialog"`, `aria-expanded`; it opens the **create sheet**.
- **You** shows the user's avatar (`NavAvatar` → `UserAvatar`, photo or initials, `size-7`),
  `ring-2 ring-primary` when active; falls back to the `UserRound` icon. Its badge is
  `friendRequests`.

### Header (`PrivateHeader`)

- Every private page: logo (left, links to Home) · **Chat** (`MessageCircle`, `/private/chat`,
  badge `chat`) · **Notifications** bell (badge `notifications`).
- On the You tab (`/private/profile` exactly) the mobile actions become Strava-like:
  **(+)** (opens the create sheet) and the **Settings** cog (`/private/settings`); chat and the
  bell come back from `lg`.
- From `lg`: the header nav (Home, Explore, a gradient **Create** button, Groups, You with the
  avatar) and sign out (also in Settings). The old non-link initials avatar is gone: the avatar
  is the You link.

### Create sheet (`components/layout/CreateSheet.tsx`)

- Built on `components/ui/Modal` (bottom sheet on phones, centred card from `sm`): `role="dialog"`
  `aria-modal`, title "Crear", close button, Escape, scrim `bg-scrim/60`, focus trapped and
  returned to the opener. Entry animation `.ra-sheet-in` (globals.css: slides up on phones, fades
  and grows from `sm`), off with `motion-reduce:animate-none` and the global reduced-motion rule.
- Actions (icon + title + one-line description, 64 px rows): **Nueva cita**
  `/private/meetups/new`, **Nueva ruta** `/private/routes/new`, **Proponer grupo**
  `/private/groups/suggestions/new`. Choosing one closes the sheet.
- Each opener (tab bar, header) owns its own open state and sheet instance.

### Explore (`/private/explore`)

- `app/[locale]/private/explore/{page,ExploreView}.tsx`: underline `Tabs` with icons
  **Citas · Rutas · Grupos · Gente** via `?tab=meetups|routes|groups|people` (default meetups,
  `lib/explore.ts`). Switching tab drops the previous tab's filters.
- The bodies are the section pages' own components, not copies: `MeetupsList tab="upcoming"`
  (`meetups/MeetupsView.tsx`), `RoutesBrowser tab="explore"` (`routes/RoutesView.tsx`),
  `GroupsDiscover` (`groups/GroupsView.tsx`) and `PeopleSearch` (`people/PeopleView.tsx`). The
  old routes (`/private/meetups`, `/routes`, `/groups`, `/people`) still render the same pages.

### Settings (`/private/settings`)

The cog of the You tab: an iOS / Strava style grouped list (`components/settings/SettingsList.tsx`:
`SettingsSection` = uppercase heading over a `bg-card` rounded card; rows of 48px+ with icon,
label, hint or current value and chevron: `SettingsLinkRow`, `SettingsButtonRow`,
`SettingsValueRow`, `SettingsItem` for custom content).

| Section | Rows |
|---|---|
| Cuenta | Editar perfil → `/private/settings/profile` · Email (read-only) · Idioma (inline select, `LanguageSelect`: PATCH `/api/private/me { locale }` at once, then the same page in the new locale) |
| Apariencia | `ThemeSelector` inline |
| Notificaciones | → `/private/settings/notifications` |
| Privacidad | → `/private/settings/privacy` ([FEATURE_PRIVACY.md](FEATURE_PRIVACY.md), "Web") |
| Contactos | Amigos y solicitudes → `/private/contacts` (friend-request badge) · Usuarios bloqueados → `/private/contacts?tab=blocked` |
| Datos y cuenta | Descargar mis datos (`useAccountExport`, progress in the row) · Eliminar cuenta → `/private/settings/delete-account` · Cerrar sesión (through the unsaved-changes guard) |

Footer: `Rutamigo <version>` from `NEXT_PUBLIC_APP_VERSION` (next.config.js reads
`apps/web/package.json`). There are no legal pages yet; link them here when they exist.

Sub-pages use `DetailSubheader` with back to `/private/settings`; `isNavActive` keeps **Tú**
active on every `/private/settings/*` (prefix in `PRIVATE_NAV.me.also`).

- `/private/settings/profile`: the profile edit form (avatar, about, sports, email + language,
  Save in the subfooter, unsaved-changes guard). It used to be `/private/profile`.
- `/private/settings/notifications`: `NotificationPreferencesForm` + `PushPermissionCard`; the old
  `/private/profile/notifications` is a server `redirect` to it.
- `/private/profile`: your Strava-like profile (`components/profile/ProfileView`, header with Edit
  profile + Share profile, tabs Summary · Activity · Groups · Routes), see
  [FEATURE_PROFILE.md](FEATURE_PROFILE.md#web).

Strings `settings.*`, `profile.page.*`, `profile.progress.*`. Tests: `navigation.test.tsx` (hub), `settings.test.tsx`.

Strings: `private.nav.{home,explore,create,groups,me,settings,chat,notifications}`, `create.*`,
`explore.*`, `settings.*` (es/en/fr).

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
(`useShellBadges()`). Chat → header Chat icon, friendRequests → You tab, notifications → header bell.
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

`apps/web/src/components/layout/{PrivateShell,PrivateHeader,BottomTabBar,CreateSheet,NavAvatar,ShellSlots,private-nav}.tsx`,
`app/[locale]/private/{explore,settings}/`, `lib/explore.ts`,
`contexts/{ShellBadgesContext,UnsavedChangesContext}.tsx`,
`hooks/{useUnsavedChanges,useGuardedRouter,usePagedList,useInView,useUrlFilters,useVirtualKeyboard}.ts`,
`components/ui/{ListGrid,ListCardShell,DetailSubheader,BackButton,FilterPanel}.tsx`,
`components/filters/SportFilterFields.tsx`, `lib/{formSnapshot,keyboard,badges}.ts`.
Tests: `src/__tests__/{app-shell,navigation,unsaved-changes,paged-list,lists,shell-utils}.test.ts(x)`.
