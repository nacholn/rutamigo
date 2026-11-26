'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { MapPin, Mountain } from 'lucide-react';
import type { Sport } from '@rutamigo/config';
import { SportBadge } from '@rutamigo/ui';
import { adminApi } from '@/lib/api';
import { PageTitle, Panel } from '@/components/ui';

export default function DashboardPage() {
  const [sports, setSports] = useState<Sport[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    adminApi<Sport[]>('/api/webadmin/sports').then((res) =>
      res.ok ? setSports(res.data) : setError(res.error)
    );
  }, []);

  const disciplines = sports?.reduce((n, s) => n + s.disciplines.length, 0) ?? 0;

  return (
    <>
      <PageTitle title="Panel" subtitle="Estado del catálogo de Rutamigo" />
      {error && (
        <p role="alert" className="mb-4 rounded-lg bg-destructive-soft p-3 text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Link href="/sports">
          <Panel className="flex items-center gap-4 p-6 transition-transform hover:-translate-y-0.5">
            <span className="flex size-12 items-center justify-center rounded-xl bg-gradient-route text-paper">
              <Mountain className="size-6" aria-hidden="true" />
            </span>
            <div>
              <p className="font-heading text-3xl font-extrabold tabular">{sports?.length ?? '—'}</p>
              <p className="text-sm text-muted-foreground">deportes · {disciplines} modalidades</p>
            </div>
          </Panel>
        </Link>
        <Link href="/municipalities">
          <Panel className="flex items-center gap-4 p-6 transition-transform hover:-translate-y-0.5">
            <span className="flex size-12 items-center justify-center rounded-xl bg-sun text-ink">
              <MapPin className="size-6" aria-hidden="true" />
            </span>
            <div>
              <p className="font-heading text-3xl font-extrabold tabular">8.132</p>
              <p className="text-sm text-muted-foreground">municipios INE</p>
            </div>
          </Panel>
        </Link>
      </div>
      {sports && (
        <div className="mt-6 flex flex-wrap gap-2">
          {sports.map((s) => (
            <SportBadge key={s.slug} sport={s.slug}>
              {s.name.es}
            </SportBadge>
          ))}
        </div>
      )}
    </>
  );
}
