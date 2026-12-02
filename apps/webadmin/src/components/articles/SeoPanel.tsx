import { CheckCircle2, Circle } from 'lucide-react';
import { Panel } from '@/components/ui';
import { seoChecklist, snippet, type SeoInput } from '@/lib/article-seo';

/** Google result preview and the SEO checklist of one translation. */
export function SeoPanel({ input, url }: { input: SeoInput; url: string }) {
  const shown = snippet(input);
  const checks = seoChecklist(input);
  const done = checks.filter((c) => c.ok).length;

  return (
    <Panel className="space-y-4 p-5 text-sm">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold">SEO</h2>
        <span className="font-semibold tabular-nums text-muted-foreground">
          {done}/{checks.length}
        </span>
      </div>

      <div className="space-y-0.5 rounded-lg border border-border bg-card p-3" aria-label="Así se verá en Google">
        <p className="truncate text-xs text-muted-foreground">{url}</p>
        <p className="line-clamp-2 text-base font-medium text-primary">
          {shown.title || 'Título del contenido'} · Rutamigo
        </p>
        <p className="line-clamp-2 text-muted-foreground">
          {shown.description || 'Escribe un resumen o una descripción para buscadores.'}
        </p>
      </div>

      <ul className="space-y-2">
        {checks.map((check) => (
          <li key={check.id} className="flex items-start gap-2">
            {check.ok ? (
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-label="Hecho" />
            ) : (
              <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-label="Pendiente" />
            )}
            <span className={check.ok ? undefined : 'text-muted-foreground'}>{check.label}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
