'use client';

import { useEffect, useState } from 'react';
import type { Municipality } from '@rutamigo/config';
import { adminApi } from '@/lib/api';
import { Field, PageTitle, Panel, TextInput } from '@/components/ui';

/** Search over the centralised municipalities table (INE + coordinates). */
export default function MunicipalitiesPage() {
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<Municipality[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (search.trim().length < 2) {
      setResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      const res = await adminApi<Municipality[]>(
        `/api/webadmin/municipalities?search=${encodeURIComponent(search)}&limit=20`
      );
      if (res.ok) {
        setResults(res.data);
        setError(null);
      } else {
        setError(res.error);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);

  return (
    <>
      <PageTitle title="Municipios" subtitle="8.132 municipios del INE con coordenadas" />
      <Panel className="p-5">
        <Field id="search" label="Buscar municipio" hint="Sin tildes ni mayúsculas: «coruna», «rozas»…">
          {(aria) => (
            <TextInput
              {...aria}
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Vigo"
              autoComplete="off"
            />
          )}
        </Field>
        {error && (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {error}
          </p>
        )}
        {results.length > 0 && (
          <table className="mt-5 w-full text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="py-2">INE</th>
                <th className="py-2">Municipio</th>
                <th className="py-2">Provincia</th>
                <th className="py-2 text-right">Lat, Lng</th>
              </tr>
            </thead>
            <tbody>
              {results.map((m) => (
                <tr key={m.id} className="border-t border-border">
                  <td className="py-2 font-mono">{m.id}</td>
                  <td className="py-2 font-semibold">{m.name}</td>
                  <td className="py-2">{m.provinceName}</td>
                  <td className="py-2 text-right font-mono text-xs tabular">
                    {m.latitude.toFixed(4)}, {m.longitude.toFixed(4)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}
