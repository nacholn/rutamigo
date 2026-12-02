import { ARTICLE_LIMITS } from '@rutamigo/config';

/** What the editor knows about one translation, to judge its SEO. */
export interface SeoInput {
  title: string;
  metaTitle: string;
  metaDescription: string;
  excerpt: string;
  bodyMd: string;
  hasCover: boolean;
  coverAlt: string;
  /** The other language has a version too (hreflang). */
  translated: boolean;
}

export interface SeoCheck {
  id: string;
  ok: boolean;
  label: string;
}

const words = (markdown: string) =>
  markdown.replace(/[#>*_`[\]()!-]/g, ' ').split(/\s+/).filter(Boolean).length;

/** Title and description as Google shows them (the SEO fields win over the visible ones). */
export function snippet(input: Pick<SeoInput, 'title' | 'metaTitle' | 'metaDescription' | 'excerpt'>) {
  return {
    title: (input.metaTitle || input.title).trim(),
    description: (input.metaDescription || input.excerpt).trim(),
  };
}

export const inRange = (length: number, [min, max]: readonly [number, number]) =>
  length >= min && length <= max;

/** Checklist of the editor's SEO panel: each item says what to fix in plain words. */
export function seoChecklist(input: SeoInput): SeoCheck[] {
  const { title, description } = snippet(input);
  const [tMin, tMax] = ARTICLE_LIMITS.metaTitleIdeal;
  const [dMin, dMax] = ARTICLE_LIMITS.metaDescriptionIdeal;
  const count = words(input.bodyMd);
  return [
    {
      id: 'title',
      ok: inRange(title.length, ARTICLE_LIMITS.metaTitleIdeal),
      label: `Título para Google de ${tMin} a ${tMax} caracteres (ahora ${title.length})`,
    },
    {
      id: 'description',
      ok: inRange(description.length, ARTICLE_LIMITS.metaDescriptionIdeal),
      label: `Descripción de ${dMin} a ${dMax} caracteres (ahora ${description.length})`,
    },
    {
      id: 'headings',
      ok: /^##\s+\S/m.test(input.bodyMd),
      label: 'El texto tiene subtítulos (## ) que organizan el contenido',
    },
    {
      id: 'length',
      ok: count >= 300,
      label: `Al menos 300 palabras (ahora ${count})`,
    },
    {
      id: 'links',
      ok: /\]\(\/(es|en)\//.test(input.bodyMd),
      label: 'Enlaza a otra página de Rutamigo (grupos, rutas, otra noticia…)',
    },
    {
      id: 'cover',
      ok: input.hasCover && input.coverAlt.trim().length > 0,
      label: 'Imagen de portada con descripción (texto alternativo)',
    },
    {
      id: 'translated',
      ok: input.translated,
      label: 'Tiene versión en el otro idioma',
    },
  ];
}
