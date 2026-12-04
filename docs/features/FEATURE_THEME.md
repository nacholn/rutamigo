# Tema: claro, oscuro o sistema

La web (y la futura app Capacitor) respeta el modo del dispositivo y deja forzar claro u oscuro.
Las reglas de diseño para que una pantalla funcione en los dos modos están en
[DESIGN_SYSTEM.md](../guides/DESIGN_SYSTEM.md#modo-oscuro).

## Preferencia

| Valor | Efecto |
|---|---|
| `system` (por defecto) | `.dark` si `prefers-color-scheme: dark`; sigue los cambios en vivo |
| `light` | Nunca `.dark` |
| `dark` | Siempre `.dark` |

- **Cookie** `ra_theme` (`Max-Age` 1 año, `Path=/`, `SameSite=Lax`). Fuente de verdad.
- **Espejo** en localStorage `ra_theme` (vía `lib/storage.ts`), por si la cookie no está.
- Valor desconocido o ausente → `system` (`parseThemeMode`).
- Es preferencia del dispositivo, no del perfil: no se guarda en el backend.

## Piezas

| Archivo | Qué hace |
|---|---|
| `packages/ui/src/theme.css` | Bloque `.dark` (tokens semánticos, sombras `--ra-shadow-*`, `color-scheme: dark`) y `@custom-variant dark` |
| `apps/web/src/lib/theme.ts` | Helpers puros (`parseThemeMode`, `resolveTheme`, `readThemeCookie`, `themeCookieString`, `applyTheme`) y `THEME_INIT_SCRIPT` |
| `apps/web/src/app/[locale]/layout.tsx` | Script en línea en `<head>` (antes de pintar), `suppressHydrationWarning` en `<html>`, `themeColor` por media query |
| `apps/web/src/contexts/ThemeContext.tsx` | `ThemeProvider` + `useTheme()` → `{ mode, resolved, setMode }`; montado en `components/providers/Providers.tsx` |
| `apps/web/src/components/settings/ThemeSelector.tsx` | Tres tarjetas radio (Claro / Oscuro / Sistema). Hoy al final de Ajustes de perfil, sección «Apariencia» |
| `apps/web/src/lib/seo.ts` | `THEME_COLOR_LIGHT` (Paper `#FFF9F4`), `THEME_COLOR_DARK` (Ink `#1B1035`), `THEME_COLORS` |

## Flujo

1. **Antes de pintar**: `THEME_INIT_SCRIPT` lee la cookie, luego localStorage, y resuelve
   `system` con `matchMedia`. Pone `.dark` y `style.colorScheme` en `<html>`. Nunca lanza.
2. **Hidratación**: React no toca la clase añadida (`suppressHydrationWarning`, y la `className`
   de `<html>` no cambia entre renders).
3. **ThemeProvider**: tras montar lee la preferencia guardada (SSR siempre renderiza `system`
   para no desajustar la hidratación); desde ahí aplica cada cambio con `applyTheme` y, en
   `system`, escucha `change` de `prefers-color-scheme`.
4. **setMode**: escribe cookie + localStorage y aplica al instante. Sonner (`Toaster`) recibe
   `theme={resolved}`.
5. **Barra del navegador**: el viewport emite dos `<meta name="theme-color">` con media query.
   Con modo forzado, `applyTheme` les pone el color resuelto; al volver a `system` restaura el
   original (guardado en `data-ra-default`).

## Por qué no se lee la cookie en el servidor

El layout de idioma es estático/ISR (`generateStaticParams`, `revalidate` en portada y
noticias). Llamar a `cookies()` ahí volvería dinámicas todas las páginas. El script en línea da
el mismo resultado sin parpadeo; el único caso que no cubre es «oscuro forzado con JavaScript
desactivado». `readThemeCookie` acepta una cabecera `Cookie`, así que se puede pasar al servidor
si algún día compensa.

## Tests

`apps/web/src/__tests__/theme.test.tsx`: helpers, script de arranque, `ThemeContext` (cookie,
localStorage, clase, escucha del dispositivo) y `ThemeSelector`.

## Pendiente

- Pantalla de Ajustes propia (fase posterior); el selector se moverá allí.
- Capacitor: `@capacitor/status-bar` con el color resuelto.
