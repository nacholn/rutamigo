'use client';

import { useState } from 'react';
import { SlidersHorizontal, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { GROUP_NEAR_DEFAULT_RADIUS_KM, isLevel, isSportSlug } from '@rutamigo/config';
import { SportFilterFields } from '@/components/filters/SportFilterFields';
import { FilterPanel } from '@/components/ui/FilterPanel';
import { Button, Field, TextInput, inputClass } from '@/components/ui/form';
import { useMunicipality } from '@/hooks/useMunicipality';
import type { UrlFilters } from '@/hooks/useUrlFilters';
import { GROUP_RADIUS_OPTIONS, readRadius, type GroupFilterValues } from '@/lib/groups';

type ChipKey = 'q' | 'sport' | 'discipline' | 'level' | 'municipality';

/**
 * Group search filters (private Discover and the public list): a "Filters" button with the
 * applied ones as removable chips, and a FilterPanel with name, sport, discipline, level, town
 * and how the town applies (that town, nearby within a radius, or its whole province).
 */
export function GroupFilters({ filters, idPrefix }: { filters: UrlFilters<GroupFilterValues>; idPrefix: string }) {
  const t = useTranslations('groups.filters');
  const sportsT = useTranslations('sports');
  const levelsT = useTranslations('levels');
  const [open, setOpen] = useState(false);
  const [appliedTown] = useMunicipality(filters.applied.municipality);
  const { applied, draft } = filters;
  const panelId = `${idPrefix}-panel`;

  const townLabel = () => {
    const name = appliedTown?.name ?? applied.municipality;
    if (applied.area === 'near') return t('chipNear', { town: name, km: readRadius(applied.radius) });
    if (applied.area === 'province') return t('chipProvince', { province: appliedTown?.provinceName ?? name });
    return name;
  };

  const sport = isSportSlug(applied.sport) ? applied.sport : null;
  const chips = [
    applied.q && { key: 'q' as const, label: `“${applied.q}”` },
    sport && { key: 'sport' as const, label: sportsT(`${sport}.name`) },
    sport && applied.discipline && {
      key: 'discipline' as const,
      label: sportsT(`disciplines.${sport}.${applied.discipline}`),
    },
    isLevel(applied.level) && { key: 'level' as const, label: levelsT(applied.level) },
    applied.municipality && { key: 'municipality' as const, label: townLabel() },
  ].filter((chip): chip is { key: ChipKey; label: string } => Boolean(chip));

  const close = () => setOpen(false);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls={panelId}
          className="px-5"
        >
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
            <SportFilterFields
              idPrefix={idPrefix}
              values={draft}
              onChange={(patch) => filters.setDraft(patch as Partial<GroupFilterValues>)}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                id={`${idPrefix}-area`}
                label={t('area')}
                hint={draft.municipality ? undefined : t('areaHint')}
              >
                {(aria) => (
                  <select
                    {...aria}
                    className={inputClass}
                    value={draft.municipality ? draft.area : ''}
                    disabled={!draft.municipality}
                    onChange={(e) => filters.setDraft({ area: e.target.value })}
                  >
                    <option value="">{t('areaTown')}</option>
                    <option value="near">{t('areaNear')}</option>
                    <option value="province">{t('areaProvince')}</option>
                  </select>
                )}
              </Field>
              {draft.municipality && draft.area === 'near' && (
                <Field id={`${idPrefix}-radius`} label={t('radius')}>
                  {(aria) => (
                    <select
                      {...aria}
                      className={inputClass}
                      value={String(readRadius(draft.radius))}
                      onChange={(e) =>
                        filters.setDraft({
                          radius: e.target.value === String(GROUP_NEAR_DEFAULT_RADIUS_KM) ? '' : e.target.value,
                        })
                      }
                    >
                      {GROUP_RADIUS_OPTIONS.map((km) => (
                        <option key={km} value={km}>
                          {t('radiusKm', { km })}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
              )}
            </div>
          </FilterPanel>
        </div>
      )}
    </div>
  );
}
