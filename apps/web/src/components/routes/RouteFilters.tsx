'use client';

import { useEffect, useState } from 'react';
import { SlidersHorizontal, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { SPORT_SLUGS, isSportSlug, type Municipality } from '@rutamigo/config';
import { MunicipalityPicker } from '@/components/profile/MunicipalityPicker';
import { FilterPanel } from '@/components/ui/FilterPanel';
import { Button, Field, TextInput, inputClass } from '@/components/ui/form';
import { useMunicipality } from '@/hooks/useMunicipality';
import type { UrlFilters } from '@/hooks/useUrlFilters';
import { ROUTE_RADIUS_OPTIONS, readRouteRadius, type RouteFilterValues } from '@/lib/routes';

type ChipKey = 'q' | 'sport' | 'municipality' | 'distanceMin' | 'distanceMax';

/**
 * Route search filters (private Explore and the public list): a "Filters" button with the
 * applied ones as removable chips, and a FilterPanel with name, sport, town + radius and a
 * distance range (km).
 */
export function RouteFilters({ filters, idPrefix }: { filters: UrlFilters<RouteFilterValues>; idPrefix: string }) {
  const t = useTranslations('routes.filters');
  const sportsT = useTranslations('sports');
  const [open, setOpen] = useState(false);
  const [appliedTown] = useMunicipality(filters.applied.municipality);
  const [draftTown, setDraftTown] = useState<Pick<Municipality, 'id' | 'name' | 'provinceName'> | null>(null);
  const { applied, draft } = filters;
  const panelId = `${idPrefix}-panel`;

  // The panel's town follows the draft (opened with an applied town, cleared…).
  useEffect(() => {
    if (!draft.municipality) setDraftTown(null);
    else if (appliedTown && appliedTown.id === draft.municipality) setDraftTown(appliedTown);
  }, [draft.municipality, appliedTown]);

  const radius = readRouteRadius(applied.radius);
  const townName = appliedTown?.name ?? applied.municipality;
  const chips = [
    applied.q && { key: 'q' as const, label: `“${applied.q}”` },
    isSportSlug(applied.sport) && { key: 'sport' as const, label: sportsT(`${applied.sport}.name`) },
    applied.municipality && {
      key: 'municipality' as const,
      label: radius ? t('chipNear', { town: townName, km: radius }) : townName,
    },
    applied.distanceMin && { key: 'distanceMin' as const, label: t('chipMin', { km: applied.distanceMin }) },
    applied.distanceMax && { key: 'distanceMax' as const, label: t('chipMax', { km: applied.distanceMax }) },
  ].filter((chip): chip is { key: ChipKey; label: string } => Boolean(chip));

  const close = () => setOpen(false);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-controls={panelId} className="px-5">
          <SlidersHorizontal aria-hidden="true" />
          {t('button')}
          {chips.length > 0 && (
            <span className="inline-flex size-6 items-center justify-center rounded-full bg-primary text-xs text-primary-foreground tabular">
              {chips.length}
            </span>
          )}
        </Button>
        {chips.map((chip) => (
          <button
            key={chip.key}
            type="button"
            onClick={() => filters.removeKey(chip.key)}
            aria-label={t('remove', { label: chip.label })}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-secondary-soft px-4 text-sm font-bold text-foreground hover:bg-muted"
          >
            {chip.label}
            <X className="size-4" aria-hidden="true" />
          </button>
        ))}
      </div>

      {open && (
        <div id={panelId} className="mt-4">
          <FilterPanel
            title={t('title')}
            onSearch={() => {
              filters.apply();
              close();
            }}
            onCancel={() => {
              filters.cancel();
              close();
            }}
            onClear={filters.clear}
            canClear={filters.hasDraft}
          >
            <Field id={`${idPrefix}-q`} label={t('name')}>
              {(aria) => (
                <TextInput
                  {...aria}
                  type="search"
                  autoComplete="off"
                  enterKeyHint="search"
                  maxLength={100}
                  placeholder={t('namePlaceholder')}
                  value={draft.q}
                  onChange={(e) => filters.setDraft({ q: e.target.value })}
                />
              )}
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id={`${idPrefix}-sport`} label={t('sport')}>
                {(aria) => (
                  <select {...aria} className={inputClass} value={draft.sport} onChange={(e) => filters.setDraft({ sport: e.target.value })}>
                    <option value="">{t('any')}</option>
                    {SPORT_SLUGS.map((slug) => (
                      <option key={slug} value={slug}>
                        {sportsT(`${slug}.name`)}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field id={`${idPrefix}-municipality`} label={t('municipality')}>
                {(aria) => (
                  <MunicipalityPicker
                    aria={aria}
                    value={draftTown}
                    onChange={(next) => {
                      setDraftTown(next);
                      filters.setDraft({ municipality: next?.id ?? '', radius: next ? draft.radius : '' });
                    }}
                  />
                )}
              </Field>
              <Field id={`${idPrefix}-radius`} label={t('radius')} hint={draft.municipality ? undefined : t('radiusHint')}>
                {(aria) => (
                  <select
                    {...aria}
                    className={inputClass}
                    disabled={!draft.municipality}
                    value={draft.municipality ? String(readRouteRadius(draft.radius) ?? '') : ''}
                    onChange={(e) => filters.setDraft({ radius: e.target.value })}
                  >
                    <option value="">{t('radiusTown')}</option>
                    {ROUTE_RADIUS_OPTIONS.map((km) => (
                      <option key={km} value={km}>
                        {t('radiusKm', { km })}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field id={`${idPrefix}-distanceMin`} label={t('distanceMin')}>
                  {(aria) => (
                    <TextInput
                      {...aria}
                      inputMode="decimal"
                      autoComplete="off"
                      value={draft.distanceMin}
                      onChange={(e) => filters.setDraft({ distanceMin: e.target.value })}
                    />
                  )}
                </Field>
                <Field id={`${idPrefix}-distanceMax`} label={t('distanceMax')}>
                  {(aria) => (
                    <TextInput
                      {...aria}
                      inputMode="decimal"
                      autoComplete="off"
                      value={draft.distanceMax}
                      onChange={(e) => filters.setDraft({ distanceMax: e.target.value })}
                    />
                  )}
                </Field>
              </div>
            </div>
          </FilterPanel>
        </div>
      )}
    </div>
  );
}
