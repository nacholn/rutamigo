'use client';

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { UserStatsWeek } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import { formatAxis, formatKm, isEmptyWeeks, monthTicks, niceMax, weekRangeLabel } from '@/lib/profile-stats';

/** Chart height in px (the width is the container's real width). */
export const CHART_HEIGHT = 160;
/** Width used until ResizeObserver reports (and in tests). */
const FALLBACK_WIDTH = 320;
const PAD = { top: 10, right: 44, bottom: 24, left: 10 } as const;

/** The container's real width in px, kept live with ResizeObserver. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(FALLBACK_WIDTH);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () => {
      const next = Math.round(node.getBoundingClientRect().width);
      if (next > 0) setWidth(next);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/**
 * Weekly distance of the last N weeks as a line with dots (Strava's profile chart), drawn as a
 * hand-built SVG at the container's real pixel size: three gridlines labelled on the right
 * (0, half, a "nice" top), month names under the weeks that start a month, and the selected week
 * marked with a vertical line and a bigger dot. Tap / hover a week (or use ←/→ on the focused
 * chart) to select it. Screen readers get a summary (`role="img"`) and a hidden table.
 */
export function WeeklyChart({
  weeks,
  selected,
  onSelect,
}: {
  weeks: readonly UserStatsWeek[];
  selected: number;
  onSelect: (index: number) => void;
}) {
  const t = useTranslations('profile.progress');
  const locale = useLocale();
  const [ref, width] = useWidth();
  const n = weeks.length;
  const max = Math.max(0, ...weeks.map((w) => w.distanceKm));
  const top = niceMax(max);
  const plotW = Math.max(1, width - PAD.left - PAD.right);
  const plotH = CHART_HEIGHT - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (n <= 1 ? plotW / 2 : (i * plotW) / (n - 1));
  const y = (km: number) => PAD.top + plotH - (Math.min(km, top) / top) * plotH;
  const step = n <= 1 ? plotW : plotW / (n - 1);
  const points = weeks.map((w, i) => `${x(i).toFixed(1)},${y(w.distanceKm).toFixed(1)}`).join(' ');
  const total = weeks.reduce((sum, w) => sum + w.distanceKm, 0);
  const ticks = monthTicks(weeks, locale);
  const empty = isEmptyWeeks(weeks);
  const current = Math.min(Math.max(selected, 0), n - 1);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowLeft' && current > 0) onSelect(current - 1);
    else if (event.key === 'ArrowRight' && current < n - 1) onSelect(current + 1);
    else if (event.key === 'Home') onSelect(0);
    else if (event.key === 'End') onSelect(n - 1);
    else return;
    event.preventDefault();
  };

  if (n === 0) return null;

  return (
    <div>
      <div
        ref={ref}
        role="group"
        tabIndex={0}
        aria-label={t('chartKeys')}
        onKeyDown={onKeyDown}
        className="relative w-full rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
        data-testid="weekly-chart"
      >
        <svg
          role="img"
          aria-label={t('chartLabel', { weeks: n, total: formatKm(total, locale), max: formatKm(max, locale) })}
          width={width}
          height={CHART_HEIGHT}
          viewBox={`0 0 ${width} ${CHART_HEIGHT}`}
          className="block touch-pan-y select-none overflow-visible text-muted-foreground"
        >
          {[0, top / 2, top].map((value) => (
            <g key={value} aria-hidden="true">
              <line
                x1={PAD.left}
                x2={PAD.left + plotW}
                y1={y(value)}
                y2={y(value)}
                className="stroke-border"
                strokeWidth={1}
                strokeDasharray={value === 0 ? undefined : '3 3'}
              />
              <text
                x={width - 4}
                y={y(value)}
                dy="0.35em"
                textAnchor="end"
                className="fill-muted-foreground text-xs tabular"
                data-testid="chart-gridline-label"
              >
                {value === top ? t('axisKm', { value: formatAxis(value, locale) }) : formatAxis(value, locale)}
              </text>
            </g>
          ))}

          {ticks.map((tick) => (
            <text
              key={`${tick.index}-${tick.label}`}
              x={x(tick.index)}
              y={CHART_HEIGHT - 6}
              textAnchor={tick.index === 0 ? 'start' : 'middle'}
              className="fill-muted-foreground text-xs capitalize"
              aria-hidden="true"
              data-testid="chart-month"
            >
              {tick.label}
            </text>
          ))}

          <line
            x1={x(current)}
            x2={x(current)}
            y1={PAD.top}
            y2={PAD.top + plotH}
            className="stroke-foreground"
            strokeWidth={1.5}
            aria-hidden="true"
            data-testid="chart-selected-line"
          />
          <polyline
            points={points}
            fill="none"
            className="stroke-primary"
            strokeWidth={2.5}
            strokeLinejoin="round"
            strokeLinecap="round"
            aria-hidden="true"
          />
          {weeks.map((week, i) => (
            <circle
              key={week.weekStart}
              cx={x(i)}
              cy={y(week.distanceKm)}
              r={i === current ? 6 : 3.5}
              className={cn(i === current ? 'fill-card stroke-primary' : 'fill-primary stroke-card')}
              strokeWidth={i === current ? 3 : 1.5}
              aria-hidden="true"
              data-testid="chart-point"
              data-selected={i === current || undefined}
            />
          ))}
          {weeks.map((week, i) => (
            <rect
              key={`hit-${week.weekStart}`}
              x={x(i) - step / 2}
              y={0}
              width={step}
              height={CHART_HEIGHT}
              fill="transparent"
              className="cursor-pointer"
              aria-hidden="true"
              data-testid={`chart-week-${i}`}
              onClick={() => onSelect(i)}
              onPointerEnter={(event) => {
                if (event.pointerType === 'mouse') onSelect(i);
              }}
            />
          ))}
        </svg>
      </div>

      {empty && (
        <p className="mt-2 text-center text-sm font-semibold text-muted-foreground" data-testid="chart-empty">
          {t('empty')}
        </p>
      )}

      <table className="sr-only" data-testid="chart-table">
        <caption>{t('tableCaption')}</caption>
        <thead>
          <tr>
            <th scope="col">{t('week')}</th>
            <th scope="col">{t('distance')}</th>
            <th scope="col">{t('meetups')}</th>
          </tr>
        </thead>
        <tbody>
          {weeks.map((week) => (
            <tr key={week.weekStart}>
              <th scope="row">{weekRangeLabel(week.weekStart, locale)}</th>
              <td>{t('km', { value: formatKm(week.distanceKm, locale) })}</td>
              <td>{week.meetups}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
