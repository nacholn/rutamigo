'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, FileUp, ImageIcon } from 'lucide-react';
import type { ArticleImportBundle, ArticleImportItem, ArticleImportResult } from '@rutamigo/config';
import { toast } from '@rutamigo/ui';
import { Button, PageTitle, Panel, Pill } from '@/components/ui';
import { adminApi } from '@/lib/api';
import {
  CATEGORY_LABELS,
  IMPORT_STATUS_LABELS,
  articleErrorMessage,
  importReason,
  parseImportFile,
  sportsLabel,
} from '@/lib/articles';
import { formatDateTime } from '@/lib/dates';
import { SPORT_LABEL } from '@/lib/groups';

const STATUS_TONES = {
  valid: 'primary',
  created: 'success',
  skipped: 'neutral',
  failed: 'danger',
} as const;

/**
 * Webadmin → Noticias → Importar: choose a JSON file (data/news-import/*.json), check it with a
 * dry run (nothing is written), then import. Each article becomes a draft with its cover photo
 * downloaded from Wikimedia Commons; the ones whose URL already exists are left alone.
 */
export default function ImportArticlesPage() {
  const [fileName, setFileName] = useState('');
  const [bundle, setBundle] = useState<ArticleImportBundle | null>(null);
  const [report, setReport] = useState<ArticleImportResult | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (data: ArticleImportBundle, dryRun: boolean) => {
    setBusy(true);
    const result = await adminApi<ArticleImportResult>('/api/webadmin/articles/import', {
      method: 'POST',
      json: { ...data, dryRun },
    });
    setBusy(false);
    if (!result.ok) {
      toast.error(articleErrorMessage(result));
      return;
    }
    setReport(result.data);
    if (!dryRun) {
      const created = result.data.items.filter((r) => r.status === 'created').length;
      toast.success(
        `${created} ${created === 1 ? 'noticia creada' : 'noticias creadas'} como borrador`
      );
    }
  };

  const choose = async (file: File | undefined) => {
    setReport(null);
    setBundle(null);
    if (!file) return;
    setFileName(file.name);
    const parsed = parseImportFile(await file.text());
    if (!parsed.ok) {
      toast.error(parsed.error);
      return;
    }
    setBundle(parsed.bundle);
    await run(parsed.bundle, true);
  };

  const toCreate = report?.dryRun ? report.items.filter((r) => r.status === 'valid').length : 0;
  const itemAt = (index: number): ArticleImportItem | undefined => bundle?.items[index];

  return (
    <>
      <Link
        href="/articles"
        className="mb-4 inline-flex items-center gap-2 text-sm font-semibold text-primary hover:underline"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Volver a noticias
      </Link>
      <PageTitle
        title="Importar noticias"
        subtitle="Un fichero JSON con varias noticias: se crean como borrador para revisarlas y publicarlas."
      />

      <Panel className="mb-6 space-y-3 p-5 text-sm">
        <label
          htmlFor="import-file"
          className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-primary px-4 font-semibold text-primary-foreground hover:bg-primary/90 [&_svg]:size-4"
        >
          <FileUp aria-hidden="true" />
          Elegir fichero
        </label>
        <input
          id="import-file"
          type="file"
          accept="application/json,.json"
          className="sr-only"
          data-testid="import-file"
          onChange={(e) => {
            void choose(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        {fileName && <span className="ml-3 font-semibold">{fileName}</span>}
        <p className="text-muted-foreground">
          Primero se comprueba sin guardar nada. Las fotos de portada se descargan de Wikimedia
          Commons y se guarda su crédito. Si una noticia ya existe (misma URL), no se toca: puedes
          importar el mismo fichero las veces que quieras.
        </p>
      </Panel>

      {report && (
        <Panel className="overflow-x-auto">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
            <p className="font-semibold">
              {report.dryRun
                ? `Comprobado: ${toCreate} de ${report.items.length} se crearán.`
                : `Importado: ${report.items.filter((r) => r.status === 'created').length} creadas de ${report.items.length}.`}
            </p>
            {report.dryRun && bundle && (
              <Button
                loading={busy}
                disabled={toCreate === 0}
                onClick={() => void run(bundle, false)}
              >
                Importar {toCreate} {toCreate === 1 ? 'noticia' : 'noticias'}
              </Button>
            )}
          </div>
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead className="border-b border-border bg-secondary/60 text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Noticia</th>
                <th className="px-4 py-3">Clasificación</th>
                <th className="px-4 py-3">Fecha</th>
                <th className="px-4 py-3">Portada</th>
                <th className="px-4 py-3">Resultado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {report.items.map((row) => {
                const item = itemAt(row.index);
                const reason = importReason(row);
                return (
                  <tr key={row.index} data-testid="import-row">
                    <td className="px-4 py-3">
                      {row.id ? (
                        <Link
                          href={`/articles/${row.id}`}
                          className="font-semibold hover:text-primary hover:underline"
                        >
                          {row.title || row.key}
                        </Link>
                      ) : (
                        <span className="font-semibold">
                          {row.title || row.key || `Noticia ${row.index + 1}`}
                        </span>
                      )}
                      <span className="block text-xs text-muted-foreground">{row.key}</span>
                    </td>
                    <td className="px-4 py-3">
                      {item?.category && (
                        <span className="block">{CATEGORY_LABELS[item.category]}</span>
                      )}
                      <span className="block text-xs text-muted-foreground">
                        {sportsLabel(item?.sports ?? [], SPORT_LABEL)}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {item?.publishedAt ? formatDateTime(item.publishedAt) : '—'}
                    </td>
                    <td className="px-4 py-3">
                      {item?.cover ? (
                        <span className="inline-flex items-center gap-1" title={item.cover.credit}>
                          <ImageIcon className="size-4" aria-hidden="true" />
                          Sí
                        </span>
                      ) : (
                        'No'
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <Pill tone={STATUS_TONES[row.status]}>
                        {IMPORT_STATUS_LABELS[row.status]}
                      </Pill>
                      {reason && (
                        <span className="mt-1 block text-xs text-muted-foreground">{reason}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>
      )}
    </>
  );
}
