'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowLeft, FileUp } from 'lucide-react';
import type { DemoImportBundle, DemoImportItemResult, DemoImportResult } from '@rutamigo/config';
import { toast } from '@rutamigo/ui';
import { Button, PageTitle, Panel, Pill } from '@/components/ui';
import { adminApi } from '@/lib/api';
import {
  DEMO_IMPORT_STATUS_LABELS,
  demoImportErrorMessage,
  demoImportReason,
  parseDemoImportFile,
} from '@/lib/demo-import';

const STATUS_TONES = {
  valid: 'primary',
  created: 'success',
  skipped: 'neutral',
  failed: 'danger',
} as const;

export interface ImportColumn<T> {
  header: string;
  cell: (item: T | undefined, row: DemoImportItemResult) => ReactNode;
}

export interface ImportPanelProps<T> {
  title: string;
  subtitle: string;
  backHref: string;
  backLabel: string;
  endpoint: `/api/webadmin/${string}`;
  /** «usuario» / «usuarios». */
  noun: { one: string; many: string };
  help: ReactNode;
  warning?: ReactNode;
  columns: ImportColumn<T>[];
  /** Link of a created row (its admin page), if any. */
  hrefOf?: (row: DemoImportItemResult) => string | null;
}

/**
 * Choose a JSON file (data/demo-import/*.json), check it with a dry run (nothing is written),
 * then import. One row per item: «Se creará», «Ya existe» or «Error» with its reason.
 */
export function ImportPanel<T>({
  title,
  subtitle,
  backHref,
  backLabel,
  endpoint,
  noun,
  help,
  warning,
  columns,
  hrefOf,
}: ImportPanelProps<T>) {
  const [fileName, setFileName] = useState('');
  const [bundle, setBundle] = useState<DemoImportBundle<T> | null>(null);
  const [report, setReport] = useState<DemoImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const label = (n: number) => `${n} ${n === 1 ? noun.one : noun.many}`;

  const run = async (data: DemoImportBundle<T>, dryRun: boolean) => {
    setBusy(true);
    const result = await adminApi<DemoImportResult>(endpoint, { method: 'POST', json: { ...data, dryRun } });
    setBusy(false);
    if (!result.ok) {
      toast.error(demoImportErrorMessage(result));
      return;
    }
    setReport(result.data);
    if (!dryRun) toast.success(`Importado: ${label(result.data.items.filter((r) => r.status === 'created').length)}`);
  };

  const choose = async (file: File | undefined) => {
    setReport(null);
    setBundle(null);
    if (!file) return;
    setFileName(file.name);
    const parsed = parseDemoImportFile<T>(await file.text());
    if (!parsed.ok) {
      toast.error(parsed.error);
      return;
    }
    setBundle(parsed.bundle);
    await run(parsed.bundle, true);
  };

  const toCreate = report?.dryRun ? report.items.filter((r) => r.status === 'valid').length : 0;

  return (
    <>
      <Link href={backHref} className="mb-4 inline-flex items-center gap-2 text-sm font-semibold text-primary hover:underline">
        <ArrowLeft className="size-4" aria-hidden="true" />
        {backLabel}
      </Link>
      <PageTitle title={title} subtitle={subtitle} />

      {warning && (
        <p role="note" className="mb-4 rounded-lg border border-destructive/40 bg-destructive-soft p-4 text-sm font-semibold text-destructive">
          {warning}
        </p>
      )}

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
        <div className="text-muted-foreground">{help}</div>
      </Panel>

      {report && (
        <Panel className="overflow-x-auto">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
            <p className="font-semibold">
              {report.dryRun
                ? `Comprobado: ${toCreate} de ${report.items.length} se crearán.`
                : `Importado: ${report.items.filter((r) => r.status === 'created').length} creados de ${report.items.length}.`}
            </p>
            {report.dryRun && bundle && (
              <Button loading={busy} disabled={toCreate === 0} onClick={() => void run(bundle, false)}>
                Importar {label(toCreate)}
              </Button>
            )}
          </div>
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-border bg-secondary/60 text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Elemento</th>
                {columns.map((c) => (
                  <th key={c.header} className="px-4 py-3">
                    {c.header}
                  </th>
                ))}
                <th className="px-4 py-3">Resultado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {report.items.map((row) => {
                const item = bundle?.items[row.index];
                const reason = demoImportReason(row);
                const href = hrefOf?.(row) ?? null;
                const name = row.title || row.key || `Elemento ${row.index + 1}`;
                return (
                  <tr key={row.index} data-testid="import-row">
                    <td className="px-4 py-3">
                      {href ? (
                        <Link href={href} className="font-semibold hover:text-primary hover:underline">
                          {name}
                        </Link>
                      ) : (
                        <span className="font-semibold">{name}</span>
                      )}
                      {row.key && row.key !== name && <span className="block text-xs text-muted-foreground">{row.key}</span>}
                    </td>
                    {columns.map((c) => (
                      <td key={c.header} className="px-4 py-3">
                        {c.cell(item, row)}
                      </td>
                    ))}
                    <td className="px-4 py-3">
                      <Pill tone={STATUS_TONES[row.status]}>{DEMO_IMPORT_STATUS_LABELS[row.status]}</Pill>
                      {reason && <span className="mt-1 block text-xs text-muted-foreground">{reason}</span>}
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
