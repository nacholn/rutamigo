'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Route as RouteIcon, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { formatRouteMinutes, isSportSlug, type RouteDetail } from '@rutamigo/config';
import { RoutePickerDialog } from '@/components/routes/RoutePickerDialog';
import { useRouteFacts } from '@/components/routes/RouteCard';
import { Alert, Button } from '@/components/ui/form';
import { privateApi } from '@/lib/api';
import { routeDefaults, toDraftRoute, type MeetupDraftRoute } from '@/lib/meetup-draft';
import { privateRoutePath } from '@/lib/routes';
import { OptionalLabel, type MeetupStepProps } from './shared';

/** The route of a `?route=` link (null when it is not available). */
export async function loadMeetupRoute(idOrSlug: string): Promise<MeetupDraftRoute | null> {
  const res = await privateApi<RouteDetail>(`/api/private/routes/${encodeURIComponent(idOrSlug)}`);
  if (!res.ok || !res.data.isPublished) return null;
  return toDraftRoute(res.data);
}

/**
 * Step 3's optional route: "Choose a route" opens the picker (the meetup's sport only, the
 * group's routes first); the chosen one shows its stats and a notice that distance, elevation
 * and duration left empty are taken from it.
 */
export function MeetupRouteField({ draft, set, error, idPrefix }: MeetupStepProps) {
  const t = useTranslations('routes.meetup');
  const locale = useLocale();
  const facts = useRouteFacts();
  const [open, setOpen] = useState(false);
  const route = draft.route ?? null;
  const sport = isSportSlug(draft.sport) ? draft.sport : null;
  const defaults = routeDefaults(route, draft.sport);
  const known = route && (route.distanceKm !== null || route.elevationGainM !== null);
  const line = route
    ? [
        ...(known ? facts({ distanceKm: route.distanceKm, elevationGainM: route.elevationGainM, elevationLossM: null }) : []),
        defaults.estimatedMinutes !== null ? formatRouteMinutes(defaults.estimatedMinutes) : null,
      ].filter((v): v is string => Boolean(v))
    : [];

  return (
    <div className="space-y-2">
      <p className="text-sm font-bold" id={`${idPrefix}-route-label`}>
        <OptionalLabel>{t('title')}</OptionalLabel>
      </p>
      {route ? (
        <div className="space-y-3 rounded-xl border border-border bg-muted/40 p-3" data-testid="meetup-route">
          <div className="flex items-start gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-sport-trail-soft text-sport-trail-strong" aria-hidden="true">
              <RouteIcon className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <Link href={privateRoutePath(locale, route.slug)} target="_blank" className="block truncate font-bold underline-offset-2 hover:underline">
                {route.title}
              </Link>
              {line.length > 0 && <p className="text-sm text-muted-foreground tabular">{line.join(' · ')}</p>}
            </div>
            <button
              type="button"
              onClick={() => set({ route: null })}
              aria-label={t('remove')}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="size-5" aria-hidden="true" />
            </button>
          </div>
          <Alert tone="info">{t('prefill')}</Alert>
          <Button id={`${idPrefix}-routeId`} variant="outline" className="h-11 px-4 text-sm" onClick={() => setOpen(true)}>
            {t('change')}
          </Button>
        </div>
      ) : (
        <>
          <Button id={`${idPrefix}-routeId`} variant="outline" onClick={() => setOpen(true)} aria-describedby={`${idPrefix}-route-hint`}>
            <RouteIcon aria-hidden="true" />
            {t('choose')}
          </Button>
          <p id={`${idPrefix}-route-hint`} className="text-sm text-muted-foreground">
            {t('hint')}
          </p>
        </>
      )}
      {error('routeId') && (
        <p role="alert" className="text-sm font-semibold text-destructive">
          {error('routeId')}
        </p>
      )}
      <RoutePickerDialog
        open={open}
        onClose={() => setOpen(false)}
        title={t('choose')}
        sport={sport}
        groupId={draft.group?.id ?? null}
        disabledIds={route ? new Set([route.id]) : undefined}
        onPick={(picked) => {
          set({ route: toDraftRoute(picked) });
          setOpen(false);
        }}
      />
    </div>
  );
}
