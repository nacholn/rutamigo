'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { LocateFixed, MapPin } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { Municipality } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import { inputClass, type FieldAria } from '@/components/ui/form';
import { publicApi } from '@/lib/api';

type SearchState = 'idle' | 'searching' | 'done' | 'locating' | 'locationError';

const SEARCH_DELAY_MS = 250;
const NEAR_RADIUS_KM = 15;

/**
 * Town picker over /api/public/municipalities (INE): type-ahead combobox (arrows, Enter,
 * Escape) plus "use my location", which lists the nearest towns to pick from.
 * Pass the `aria` that <Field> hands its child so the label and error stay wired.
 */
export function MunicipalityPicker({
  value,
  onChange,
  aria,
}: {
  value: Pick<Municipality, 'id' | 'name' | 'provinceName'> | null;
  onChange: (municipality: Municipality | null) => void;
  aria: FieldAria;
}) {
  const t = useTranslations('profile.municipality');
  const listId = useId();
  const statusId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Municipality[]>([]);
  const [state, setState] = useState<SearchState>('idle');
  const [active, setActive] = useState(-1);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      // An empty box keeps the "near me" results; a single letter clears stale ones.
      if (q.length === 1) setResults([]);
      setState((s) => (s === 'searching' || s === 'done' ? 'idle' : s));
      return;
    }
    let cancelled = false;
    setState('searching');
    const timer = setTimeout(async () => {
      const res = await publicApi<Municipality[]>(
        `/api/public/municipalities?search=${encodeURIComponent(q)}&limit=8`
      );
      if (cancelled) return;
      const found = res.ok ? res.data : [];
      setResults(found);
      setActive(found.length ? 0 : -1);
      setState('done');
      setOpen(true);
    }, SEARCH_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  const select = (municipality: Municipality) => {
    onChange(municipality);
    setQuery('');
    setResults([]);
    setOpen(false);
    setState('idle');
  };

  const change = () => {
    onChange(null);
    // The input appears on the next render.
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const locate = () => {
    if (!('geolocation' in navigator)) return setState('locationError');
    setState('locating');
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        const res = await publicApi<Municipality[]>(
          `/api/public/municipalities?lat=${coords.latitude.toFixed(5)}&lng=${coords.longitude.toFixed(5)}&radius=${NEAR_RADIUS_KM}&limit=5`
        );
        if (!res.ok || res.data.length === 0) return setState('locationError');
        setResults(res.data);
        setActive(0);
        setState('done');
        setOpen(true);
        inputRef.current?.focus();
      },
      () => setState('locationError'),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 }
    );
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' && results.length) {
      event.preventDefault();
      setOpen(true);
      setActive((i) => (i + 1) % results.length);
    } else if (event.key === 'ArrowUp' && results.length) {
      event.preventDefault();
      setActive((i) => (i <= 0 ? results.length - 1 : i - 1));
    } else if (event.key === 'Enter' && open && results[active]) {
      event.preventDefault(); // never submit the form from the picker
      select(results[active]);
    } else if (event.key === 'Escape') {
      setOpen(false);
    }
  };

  if (value) {
    return (
      <div className="flex min-h-12 items-center justify-between gap-3 rounded-xl border border-input bg-card px-4 py-2">
        <span className="flex items-center gap-2">
          <MapPin className="size-5 shrink-0 text-primary" aria-hidden="true" />
          <span>
            <span id={aria.id} className="font-bold">
              {value.name}
            </span>
            <span className="text-muted-foreground"> · {value.provinceName}</span>
          </span>
        </span>
        <button
          type="button"
          onClick={change}
          className="min-h-11 rounded-lg px-3 text-sm font-bold text-primary hover:bg-primary-soft"
        >
          {t('change')}
        </button>
      </div>
    );
  }

  const statusText =
    state === 'searching'
      ? t('searching')
      : state === 'locating'
        ? t('locating')
        : state === 'locationError'
          ? t('locationError')
          : state === 'done' && results.length === 0
            ? t('noResults')
            : query.trim().length < 2 && query.length > 0
              ? t('typeMore')
              : '';

  const showList = open && results.length > 0;
  const describedBy = [aria['aria-describedby'], statusId].filter(Boolean).join(' ');

  return (
    <div className="space-y-2">
      <div className="relative">
        <input
          ref={inputRef}
          id={aria.id}
          aria-invalid={aria['aria-invalid']}
          aria-describedby={describedBy}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={showList}
          aria-controls={listId}
          aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
          type="text"
          autoComplete="off"
          placeholder={t('placeholder')}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            if (state === 'locationError') setState('idle');
          }}
          onKeyDown={handleKeyDown}
          onFocus={() => results.length && setOpen(true)}
          onBlur={() => setOpen(false)}
          className={inputClass}
        />
        <ul
          id={listId}
          role="listbox"
          hidden={!showList}
          className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-auto rounded-xl border border-border bg-popover p-1 shadow-raised"
        >
          {results.map((m, i) => (
            <li
              key={m.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              // mousedown would blur the input (and close the list) before the click lands.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => select(m)}
              onMouseEnter={() => setActive(i)}
              className={cn(
                'flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2',
                i === active && 'bg-muted'
              )}
            >
              <span className="font-semibold">{m.name}</span>
              <span className="text-sm text-muted-foreground">
                {'distanceKm' in m ? `${(m as Municipality & { distanceKm: number }).distanceKm} km · ` : ''}
                {m.provinceName}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p id={statusId} aria-live="polite" className="text-sm text-muted-foreground">
          {statusText}
        </p>
        <button
          type="button"
          onClick={locate}
          disabled={state === 'locating'}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-bold text-secondary hover:bg-secondary-soft disabled:opacity-60"
        >
          <LocateFixed className="size-4" aria-hidden="true" />
          {t('useLocation')}
        </button>
      </div>
    </div>
  );
}
