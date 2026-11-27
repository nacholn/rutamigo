'use client';

import { useEffect, useState } from 'react';
import type { Sport } from '@rutamigo/config';
import { SportBadge } from '@rutamigo/ui';
import { adminApi } from '@/lib/api';
import { PageTitle, Panel, Pill } from '@/components/ui';

const METRIC_LABEL: Record<Sport['primaryMetric'], string> = {
  pace: 'Ritmo (min/km)',
  duration: 'Duración',
  speed: 'Velocidad (km/h)',
};

export default function SportsPage() {
  const [sports, setSports] = useState<Sport[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    adminApi<Sport[]>('/api/webadmin/sports').then((res) =>
      res.ok ? setSports(res.data) : setError(res.error)
    );
  }, []);

  return (
    <>
      <PageTitle
        title="Deportes"
        subtitle="Catálogo multideporte (tablas sports y sport_disciplines)"
      />
      {error && (
        <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-sm text-destructive">
          {error}
        </p>
      )}
      {!sports && !error && <p className="text-muted-foreground">Cargando…</p>}
      <div className="grid gap-4 lg:grid-cols-3">
        {sports?.map((sport) => (
          <Panel key={sport.slug} className="overflow-hidden">
            <div className="h-1.5" style={{ background: sport.color }} aria-hidden="true" />
            <div className="space-y-4 p-5">
              <div className="flex items-center justify-between gap-2">
                <SportBadge sport={sport.slug}>{sport.name.es}</SportBadge>
                <Pill tone={sport.isActive ? 'success' : 'neutral'}>
                  {sport.isActive ? 'Activo' : 'Inactivo'}
                </Pill>
              </div>
              <dl className="grid grid-cols-2 gap-2 text-sm">
                <dt className="text-muted-foreground">Slug</dt>
                <dd className="font-mono">{sport.slug}</dd>
                <dt className="text-muted-foreground">Métrica</dt>
                <dd>{METRIC_LABEL[sport.primaryMetric]}</dd>
                <dt className="text-muted-foreground">EN / FR</dt>
                <dd>
                  {sport.name.en} / {sport.name.fr}
                </dd>
              </dl>
              <div>
                <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">
                  Modalidades ({sport.disciplines.length})
                </p>
                <ul className="flex flex-wrap gap-1.5">
                  {sport.disciplines.map((d) => (
                    <li key={d.slug} className="rounded-full bg-secondary-soft px-2.5 py-0.5 text-xs font-semibold">
                      {d.name.es}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </Panel>
        ))}
      </div>
    </>
  );
}
