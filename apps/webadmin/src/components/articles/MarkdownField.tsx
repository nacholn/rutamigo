'use client';

import { useRef, useState } from 'react';
import {
  Bold,
  Eye,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Pencil,
  Quote,
  type LucideIcon,
} from 'lucide-react';
import { ARTICLE_LIMITS } from '@rutamigo/config';
import { cn, toast } from '@rutamigo/ui';
import { adminApi } from '@/lib/api';
import { IMAGE_ACCEPT } from '@/lib/group-images';
import { imageMarkdown, uploadArticleImage } from './ArticleImages';

/** How a toolbar button changes the selection. */
export type MarkdownAction = 'h2' | 'h3' | 'bold' | 'italic' | 'link' | 'ul' | 'ol' | 'quote';

/**
 * Applies a toolbar action to `text` with the selection [start, end). Inline actions wrap the
 * selection; block actions prefix each selected line. Returns the new text and selection.
 */
export function applyMarkdown(
  text: string,
  start: number,
  end: number,
  action: MarkdownAction
): { text: string; start: number; end: number } {
  const selected = text.slice(start, end);
  const wrap = (before: string, after: string, placeholder: string) => {
    const inner = selected || placeholder;
    const next = `${text.slice(0, start)}${before}${inner}${after}${text.slice(end)}`;
    return { text: next, start: start + before.length, end: start + before.length + inner.length };
  };
  if (action === 'bold') return wrap('**', '**', 'texto en negrita');
  if (action === 'italic') return wrap('*', '*', 'texto en cursiva');
  if (action === 'link') return wrap('[', '](/es/groups)', 'texto del enlace');

  // Block actions work on whole lines.
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const lineEnd = text.indexOf('\n', end) === -1 ? text.length : text.indexOf('\n', end);
  const lines = text.slice(lineStart, lineEnd).split('\n');
  const prefix = (i: number) =>
    ({ h2: '## ', h3: '### ', ul: '- ', ol: `${i + 1}. `, quote: '> ' })[action];
  const block = lines
    .map((line, i) => `${prefix(i)}${line.replace(/^(#{1,6}\s+|[-*]\s+|\d+\.\s+|>\s?)/, '')}`)
    .join('\n');
  const next = `${text.slice(0, lineStart)}${block}${text.slice(lineEnd)}`;
  return { text: next, start: lineStart, end: lineStart + block.length };
}

const TOOLS: { action: MarkdownAction; label: string; icon: LucideIcon }[] = [
  { action: 'h2', label: 'Subtítulo', icon: Heading2 },
  { action: 'h3', label: 'Subtítulo pequeño', icon: Heading3 },
  { action: 'bold', label: 'Negrita', icon: Bold },
  { action: 'italic', label: 'Cursiva', icon: Italic },
  { action: 'link', label: 'Enlace', icon: Link2 },
  { action: 'ul', label: 'Lista', icon: List },
  { action: 'ol', label: 'Lista numerada', icon: ListOrdered },
  { action: 'quote', label: 'Destacado', icon: Quote },
];

/**
 * Article text in Markdown: toolbar, image upload into the text, and a preview rendered by the
 * backend exactly as it will be published.
 */
export function MarkdownField({
  id,
  articleId,
  value,
  onChange,
  onImageUploaded,
}: {
  id: string;
  articleId: string;
  value: string;
  onChange: (value: string) => void;
  onImageUploaded: () => void;
}) {
  const area = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);

  const apply = (action: MarkdownAction) => {
    const el = area.current;
    if (!el) return;
    const next = applyMarkdown(value, el.selectionStart, el.selectionEnd, action);
    onChange(next.text);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(next.start, next.end);
    });
  };

  const insertAtCursor = (snippet: string) => {
    const el = area.current;
    const at = el ? el.selectionEnd : value.length;
    onChange(`${value.slice(0, at)}\n\n${snippet}\n\n${value.slice(at)}`.replace(/^\n+/, ''));
  };

  const uploadImage = async (picked: File | undefined) => {
    if (!picked) return;
    const pathBase = await uploadArticleImage(articleId, picked, false);
    if (!pathBase) return;
    insertAtCursor(imageMarkdown(pathBase, 'Describe la imagen'));
    toast.success('Imagen añadida al texto: cambia su descripción');
    onImageUploaded();
  };

  const togglePreview = async () => {
    if (preview !== null) return setPreview(null);
    setLoadingPreview(true);
    const result = await adminApi<{ html: string }>('/api/webadmin/articles/preview', {
      method: 'POST',
      json: { bodyMd: value },
    });
    setLoadingPreview(false);
    if (result.ok) setPreview(result.data.html);
    else toast.error(result.error);
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1 rounded-lg border border-border bg-secondary/40 p-1">
        {TOOLS.map(({ action, label, icon: Icon }) => (
          <button
            key={action}
            type="button"
            title={label}
            aria-label={label}
            disabled={preview !== null}
            onClick={() => apply(action)}
            className="flex size-9 items-center justify-center rounded hover:bg-card disabled:opacity-40"
          >
            <Icon className="size-4" aria-hidden="true" />
          </button>
        ))}
        <button
          type="button"
          title="Imagen"
          aria-label="Subir una imagen al texto"
          disabled={preview !== null}
          onClick={() => file.current?.click()}
          className="flex size-9 items-center justify-center rounded hover:bg-card disabled:opacity-40"
        >
          <ImagePlus className="size-4" aria-hidden="true" />
        </button>
        <input
          ref={file}
          type="file"
          accept={IMAGE_ACCEPT}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            void uploadImage(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          onClick={() => void togglePreview()}
          className="ml-auto inline-flex h-9 items-center gap-2 rounded px-3 text-sm font-semibold hover:bg-card"
        >
          {preview !== null ? <Pencil className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
          {loadingPreview ? 'Cargando…' : preview !== null ? 'Editar' : 'Vista previa'}
        </button>
      </div>
      {preview !== null ? (
        <div
          className={cn(
            'min-h-80 rounded-lg border border-border bg-card p-4 text-base leading-relaxed',
            '[&_h2]:mt-6 [&_h2]:text-xl [&_h2]:font-extrabold [&_h3]:mt-4 [&_h3]:text-lg [&_h3]:font-bold',
            '[&_p]:mt-3 [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:mt-3 [&_ol]:list-decimal [&_ol]:pl-6',
            '[&_a]:font-semibold [&_a]:text-primary [&_a]:underline [&_blockquote]:mt-3 [&_blockquote]:border-l-4',
            '[&_blockquote]:border-primary [&_blockquote]:bg-primary-soft [&_blockquote]:p-3 [&_img]:mt-3 [&_img]:rounded-lg'
          )}
          // Sanitised by the backend (the same HTML that will be published).
          dangerouslySetInnerHTML={{ __html: preview || '<p>(vacío)</p>' }}
        />
      ) : (
        <textarea
          ref={area}
          id={id}
          value={value}
          maxLength={ARTICLE_LIMITS.bodyMax}
          onChange={(e) => onChange(e.target.value)}
          rows={22}
          className="w-full rounded-lg border border-input bg-card p-3 font-mono text-sm leading-relaxed focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
          placeholder={'## Primer subtítulo\n\nEscribe aquí. Usa la barra para dar formato.'}
        />
      )}
      <p className="text-xs text-muted-foreground">
        Formato: ## subtítulo · **negrita** · *cursiva* · [enlace](/es/groups) · - lista · {'>'} destacado
      </p>
    </div>
  );
}
