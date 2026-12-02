'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronLeft, ChevronRight, FileUp, Pencil, Plus, Search } from 'lucide-react';
import {
  ARTICLE_CATEGORIES,
  SPORT_SLUGS,
  type AdminArticleSummary,
  type PaginatedData,
} from '@rutamigo/config';
import { toast } from '@rutamigo/ui';
import { Button, PageTitle, Panel, Pill, TextInput, inputClass } from '@/components/ui';
import { adminApi } from '@/lib/api';
import { CATEGORY_LABELS, STATUS_LABELS, sportsLabel, statusView } from '@/lib/articles';
import { SPORT_LABEL } from '@/lib/groups';
import { formatDateTime, formatRelativeDate } from '@/lib/dates';

const PAGE_SIZE = 25;

const STATUS_TONES = { draft: 'neutral', scheduled: 'accent', published: 'success' } as const;

/** «Noticias»: last edited first, with status, category and sport filters and search. */
export default function ArticlesPage() {
  const [status, setStatus] = useState('');
  const [category, setCategory] = useState('');
  const [sport, setSport] = useState('');
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<PaginatedData<AdminArticleSummary> | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const qs = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
    if (status) qs.set('status', status);
    if (category) qs.set('category', category);
    if (sport) qs.set('sport', sport);
    if (search) qs.set('search', search);
    const result = await adminApi<PaginatedData<AdminArticleSummary>>(
      `/api/webadmin/articles?${qs}`
    );
    setLoading(false);
    if (result.ok) setPage(result.data);
    else toast.error(result.error);
  }, [status, category, sport, search, offset]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const id = setTimeout(() => {
      setOffset(0);
      setSearch(searchInput.trim());
    }, 350);
    return () => clearTimeout(id);
  }, [searchInput]);

  const total = page?.total ?? 0;
  const from = total === 0 ? 0 : offset + 1;
  const to = Math.min(offset + PAGE_SIZE, total);

  return (
    <>
      <PageTitle
        title="Noticias"
        subtitle={`Publicadas en /es/noticias y /en/news · ${total} en total`}
      >
        <div className="flex flex-wrap gap-2">
          <Link
            href="/articles/import"
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-border px-4 text-sm font-semibold hover:bg-secondary [&_svg]:size-4"
          >
            <FileUp aria-hidden="true" />
            Importar
          </Link>
          <Link
            href="/articles/new"
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 [&_svg]:size-4"
          >
            <Plus aria-hidden="true" />
            Nueva noticia
          </Link>
        </div>
      </PageTitle>

      <Panel className="mb-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-[1fr_12rem_12rem_12rem]">
        <div className="relative">
          <Search
            className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <TextInput
            aria-label="Buscar por título o URL"
            placeholder="Buscar por título o URL"
            className="pl-9"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
        </div>
        <select
          aria-label="Estado"
          className={inputClass}
          value={status}
          onChange={(e) => {
            setOffset(0);
            setStatus(e.target.value);
          }}
        >
          <option value="">Todos los estados</option>
          <option value="published">Publicadas y programadas</option>
          <option value="draft">Borradores</option>
        </select>
        <select
          aria-label="Categoría"
          className={inputClass}
          value={category}
          onChange={(e) => {
            setOffset(0);
            setCategory(e.target.value);
          }}
        >
          <option value="">Todas las categorías</option>
          {ARTICLE_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABELS[c]}
            </option>
          ))}
        </select>
        <select
          aria-label="Deporte"
          className={inputClass}
          value={sport}
          onChange={(e) => {
            setOffset(0);
            setSport(e.target.value);
          }}
        >
          <option value="">Todos los deportes</option>
          {SPORT_SLUGS.map((s) => (
            <option key={s} value={s}>
              {SPORT_LABEL[s]}
            </option>
          ))}
        </select>
      </Panel>

      <Panel className="overflow-x-auto">
        <table className="w-full min-w-[820px] text-left text-sm">
          <thead className="border-b border-border bg-secondary/60 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-4 py-3">Título</th>
              <th className="px-4 py-3">Estado</th>
              <th className="px-4 py-3">Clasificación</th>
              <th className="px-4 py-3">Idiomas</th>
              <th className="px-4 py-3">Editada</th>
              <th className="px-4 py-3 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {loading && !page && (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-muted-foreground">
                  Cargando…
                </td>
              </tr>
            )}
            {page?.items.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-muted-foreground">
                  No hay noticias con estos filtros.
                </td>
              </tr>
            )}
            {page?.items.map((article) => {
              const view = statusView(article);
              return (
                <tr key={article.id} className={loading ? 'opacity-60' : undefined}>
                  <td className="px-4 py-3">
                    <Link
                      href={`/articles/${article.id}`}
                      className="font-semibold hover:text-primary hover:underline"
                    >
                      {article.title || 'Sin título'}
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      title={article.publishedAt ? formatDateTime(article.publishedAt) : undefined}
                    >
                      <Pill tone={STATUS_TONES[view]}>{STATUS_LABELS[view]}</Pill>
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span className="block font-semibold">{CATEGORY_LABELS[article.category]}</span>
                    <span className="block text-xs text-muted-foreground">
                      {sportsLabel(article.sports, SPORT_LABEL)}
                    </span>
                  </td>
                  <td className="px-4 py-3 uppercase">{article.locales.join(' · ') || '—'}</td>
                  <td className="px-4 py-3" title={formatDateTime(article.updatedAt)}>
                    {formatRelativeDate(article.updatedAt)}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end">
                      <Link
                        href={`/articles/${article.id}`}
                        className="inline-flex h-10 items-center gap-2 rounded-lg px-3 text-sm font-semibold hover:bg-secondary [&_svg]:size-4"
                      >
                        <Pencil aria-hidden="true" />
                        Editar
                        <span className="sr-only">{article.title}</span>
                      </Link>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Panel>

      {total > PAGE_SIZE && (
        <div className="mt-4 flex items-center justify-between text-sm">
          <p className="text-muted-foreground">
            {from}–{to} de {total}
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
            >
              <ChevronLeft aria-hidden="true" />
              Anterior
            </Button>
            <Button
              variant="outline"
              disabled={to >= total}
              onClick={() => setOffset(offset + PAGE_SIZE)}
            >
              Siguiente
              <ChevronRight aria-hidden="true" />
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
