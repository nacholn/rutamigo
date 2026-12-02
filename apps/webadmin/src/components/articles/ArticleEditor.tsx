'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ExternalLink, Languages, Plus, Trash2 } from 'lucide-react';
import {
  ARTICLE_CATEGORIES,
  ARTICLE_LIMITS,
  ARTICLE_LOCALES,
  SPORT_SLUGS,
  articlePath,
  slugify,
  type AdminArticleDetail,
  type ArticleCategory,
  type ArticleLocale,
  type ArticleStatus,
  type TranslateArticleResult,
} from '@rutamigo/config';
import { ConfirmDialog, cn, toast } from '@rutamigo/ui';
import { Button, Field, PageTitle, Panel, Pill, TextInput, inputClass } from '@/components/ui';
import { adminApi } from '@/lib/api';
import { inRange } from '@/lib/article-seo';
import {
  CATEGORY_LABELS,
  LOCALE_NAMES,
  STATUS_LABELS,
  applyTranslation,
  articleErrorMessage,
  buildArticlePatch,
  emptyDraft,
  hasText,
  statusView,
  toArticleForm,
  toDrafts,
  toLocalInput,
  toggleSport,
  translatableFields,
  webUrl,
  type ArticleForm,
  type Draft,
  type Drafts,
} from '@/lib/articles';
import { SPORT_LABEL } from '@/lib/groups';
import { ArticleImages } from './ArticleImages';
import { MarkdownField } from './MarkdownField';
import { SeoPanel } from './SeoPanel';

const PROVIDER_NAMES: Record<TranslateArticleResult['provider'], string> = { deepl: 'DeepL', google: 'Google Translate' };

/** Full editor of a news article: languages, text, machine translation, SEO, images, date, publishing and delete. */
export function ArticleEditor({
  article,
  onChange,
  onReload,
}: {
  article: AdminArticleDetail;
  onChange: (article: AdminArticleDetail) => void;
  onReload: () => void;
}) {
  const router = useRouter();
  const [form, setForm] = useState<ArticleForm>(() => toArticleForm(article));
  const [drafts, setDrafts] = useState<Drafts>(() => toDrafts(article));
  const [active, setActive] = useState<ArticleLocale>(article.translations[0]?.locale ?? 'es');
  const [saving, setSaving] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [confirmTranslate, setConfirmTranslate] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [web, setWeb] = useState(() => webUrl());

  useEffect(() => setWeb(webUrl(window.location)), []);

  const draft = drafts[active];
  const other = ARTICLE_LOCALES.find((l) => l !== active)!;
  const slug = draft ? draft.slug || slugify(draft.title) : '';
  const path = articlePath(active, article.type, slug);
  const status = statusView(article);
  const published = article.status === 'published';
  const live = status === 'published' && article.translations.some((t) => t.locale === active);

  const updateForm = (changes: Partial<ArticleForm>) => {
    setDirty(true);
    setForm((f) => ({ ...f, ...changes }));
  };

  const update = (changes: Partial<Draft>) => {
    setDirty(true);
    setDrafts((current) => {
      const prev = current[active] ?? emptyDraft();
      const next = { ...prev, ...changes };
      if (changes.title !== undefined && !prev.slugTouched) next.slug = slugify(changes.title);
      return { ...current, [active]: next };
    });
  };

  const save = async (nextStatus: ArticleStatus = article.status) => {
    setSaving(true);
    const result = await adminApi<AdminArticleDetail>(`/api/webadmin/articles/${article.id}`, {
      method: 'PATCH',
      json: buildArticlePatch(article, form, drafts, nextStatus),
    });
    setSaving(false);
    if (!result.ok) return toast.error(articleErrorMessage(result));
    onChange(result.data);
    setDrafts(toDrafts(result.data));
    setForm(toArticleForm(result.data));
    setDirty(false);
    toast.success(nextStatus !== article.status ? (nextStatus === 'published' ? 'Publicada' : 'Pasada a borrador') : 'Guardada');
  };

  /** Machine-translates the other language's draft into this tab (not saved: review, then Save). */
  const translate = async () => {
    setConfirmTranslate(false);
    const source = drafts[other];
    if (!source || !hasText(source)) return toast.error(`Escribe primero la versión en ${LOCALE_NAMES[other].toLowerCase()}.`);
    setTranslating(true);
    const result = await adminApi<TranslateArticleResult>('/api/webadmin/articles/translate', {
      method: 'POST',
      json: { from: other, to: active, fields: translatableFields(source) },
    });
    setTranslating(false);
    if (!result.ok) return toast.error(articleErrorMessage(result));
    setDirty(true);
    setDrafts((current) => ({ ...current, [active]: applyTranslation(current[active], result.data) }));
    toast.success(`Traducido con ${PROVIDER_NAMES[result.data.provider]}. Revísalo y guarda.`);
  };

  const askTranslate = () => (hasText(draft) ? setConfirmTranslate(true) : void translate());

  const remove = async () => {
    const result = await adminApi(`/api/webadmin/articles/${article.id}`, { method: 'DELETE' });
    if (!result.ok) return toast.error(result.error);
    toast.success('Noticia borrada');
    router.replace('/articles');
  };

  const removeLocale = (locale: ArticleLocale) => {
    setDirty(true);
    setDrafts((current) => {
      const next = { ...current };
      delete next[locale];
      return next;
    });
    setActive(ARTICLE_LOCALES.find((l) => l !== locale)!);
  };

  const seoInput = useMemo(
    () =>
      draft && {
        title: draft.title,
        metaTitle: draft.metaTitle,
        metaDescription: draft.metaDescription,
        excerpt: draft.excerpt,
        bodyMd: draft.bodyMd,
        hasCover: Boolean(article.coverImage),
        coverAlt: draft.coverAlt,
        translated: Boolean(drafts[other]),
      },
    [draft, drafts, other, article.coverImage]
  );

  const counter = (length: number, ideal: readonly [number, number], max: number) => (
    <span className={cn('tabular-nums', inRange(length, ideal) ? 'text-success' : 'text-muted-foreground')}>
      {length}/{max} · ideal {ideal[0]}–{ideal[1]}
    </span>
  );

  const translateButton = drafts[other] && (
    <Button variant="outline" loading={translating} onClick={askTranslate} data-testid="translate-button">
      <Languages aria-hidden="true" />
      {draft ? `Traducir desde ${LOCALE_NAMES[other].toLowerCase()}` : `Traducir al ${LOCALE_NAMES[active].toLowerCase()}`}
    </Button>
  );

  return (
    <>
      <Link href="/articles" className="mb-4 inline-flex items-center gap-2 text-sm font-semibold text-primary hover:underline">
        <ArrowLeft className="size-4" aria-hidden="true" />
        Volver a noticias
      </Link>
      <PageTitle title={drafts.es?.title || drafts.en?.title || 'Sin título'} subtitle="Noticia">
        <div className="flex flex-wrap items-center gap-2">
          <Pill tone={status === 'published' ? 'success' : status === 'scheduled' ? 'accent' : 'neutral'}>{STATUS_LABELS[status]}</Pill>
          {live && (
            <a
              href={`${web}${articlePath(active, article.type, article.translations.find((t) => t.locale === active)!.slug)}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-10 items-center gap-2 rounded-lg px-3 text-sm font-semibold hover:bg-secondary [&_svg]:size-4"
            >
              <ExternalLink aria-hidden="true" />
              Ver en la web
            </a>
          )}
          <Button variant="outline" loading={saving} onClick={() => void save()} disabled={!dirty}>
            Guardar
          </Button>
          <Button loading={saving} onClick={() => void save(published ? 'draft' : 'published')}>
            {published ? 'Pasar a borrador' : 'Publicar'}
          </Button>
        </div>
      </PageTitle>

      <div className="grid gap-6 lg:grid-cols-[1fr_22rem] lg:items-start">
        <div className="space-y-4">
          <div role="tablist" aria-label="Idioma" className="flex gap-1">
            {ARTICLE_LOCALES.map((locale) => (
              <button
                key={locale}
                type="button"
                role="tab"
                aria-selected={active === locale}
                onClick={() => setActive(locale)}
                className={cn(
                  'inline-flex h-10 items-center gap-2 rounded-t-lg border border-b-0 px-4 text-sm font-semibold',
                  active === locale ? 'border-border bg-card' : 'border-transparent text-muted-foreground hover:text-foreground'
                )}
              >
                {LOCALE_NAMES[locale]}
                {!drafts[locale] && <span className="text-xs font-normal">(sin versión)</span>}
              </button>
            ))}
          </div>

          <Panel className="space-y-4 rounded-tl-none p-5" role="tabpanel">
            {!draft ? (
              <div className="space-y-3 py-6 text-center">
                <p className="text-muted-foreground">
                  Esta noticia no tiene versión en {LOCALE_NAMES[active].toLowerCase()}. Sin ella no se publica en ese idioma.
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  {translateButton}
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setDirty(true);
                      setDrafts((c) => ({ ...c, [active]: emptyDraft() }));
                    }}
                  >
                    <Plus aria-hidden="true" />
                    Escribirla a mano
                  </Button>
                </div>
              </div>
            ) : (
              <>
                {translateButton && <div className="flex justify-end">{translateButton}</div>}
                <Field id="title" label="Título">
                  {(aria) => (
                    <TextInput {...aria} value={draft.title} maxLength={ARTICLE_LIMITS.titleMax} onChange={(e) => update({ title: e.target.value })} />
                  )}
                </Field>
                <Field id="slug" label="URL" hint={`${web}${path}`}>
                  {(aria) => (
                    <TextInput
                      {...aria}
                      value={draft.slug}
                      maxLength={ARTICLE_LIMITS.slugMax}
                      onChange={(e) => update({ slug: e.target.value, slugTouched: true })}
                      onBlur={() => update({ slug: slugify(draft.slug || draft.title) })}
                    />
                  )}
                </Field>
                {live && <p className="text-xs text-muted-foreground">Si cambias la URL de algo publicado, la antigua redirige a la nueva.</p>}
                <Field id="excerpt" label="Resumen" hint="Se ve bajo el título y en las listas. 1–2 frases.">
                  {(aria) => (
                    <textarea
                      {...aria}
                      rows={2}
                      value={draft.excerpt}
                      maxLength={ARTICLE_LIMITS.excerptMax}
                      onChange={(e) => update({ excerpt: e.target.value })}
                      className={cn(inputClass, 'h-auto py-2')}
                    />
                  )}
                </Field>
                <div className="space-y-1">
                  <label htmlFor="body" className="text-sm font-semibold">
                    Texto
                  </label>
                  <MarkdownField
                    id="body"
                    articleId={article.id}
                    value={draft.bodyMd}
                    onChange={(bodyMd) => update({ bodyMd })}
                    onImageUploaded={onReload}
                  />
                </div>

                <fieldset className="space-y-4 rounded-lg border border-border p-4">
                  <legend className="px-1 text-sm font-bold">Buscadores y redes</legend>
                  <Field id="metaTitle" label="Título para Google (opcional)" hint="Si lo dejas vacío se usa el título.">
                    {(aria) => (
                      <TextInput {...aria} value={draft.metaTitle} maxLength={ARTICLE_LIMITS.metaTitleMax} onChange={(e) => update({ metaTitle: e.target.value })} />
                    )}
                  </Field>
                  <p className="-mt-3 text-xs">
                    {counter((draft.metaTitle || draft.title).length, ARTICLE_LIMITS.metaTitleIdeal, ARTICLE_LIMITS.metaTitleMax)}
                  </p>
                  <Field id="metaDescription" label="Descripción para Google (opcional)" hint="Si la dejas vacía se usa el resumen.">
                    {(aria) => (
                      <textarea
                        {...aria}
                        rows={3}
                        value={draft.metaDescription}
                        maxLength={ARTICLE_LIMITS.metaDescriptionMax}
                        onChange={(e) => update({ metaDescription: e.target.value })}
                        className={cn(inputClass, 'h-auto py-2')}
                      />
                    )}
                  </Field>
                  <p className="-mt-3 text-xs">
                    {counter((draft.metaDescription || draft.excerpt).length, ARTICLE_LIMITS.metaDescriptionIdeal, ARTICLE_LIMITS.metaDescriptionMax)}
                  </p>
                  <Field id="coverAlt" label="Descripción de la portada" hint="Qué se ve en la imagen, para quien no la ve (y para Google Imágenes).">
                    {(aria) => (
                      <TextInput {...aria} value={draft.coverAlt} maxLength={ARTICLE_LIMITS.coverAltMax} onChange={(e) => update({ coverAlt: e.target.value })} />
                    )}
                  </Field>
                </fieldset>

                {drafts[other] && (
                  <button type="button" onClick={() => removeLocale(active)} className="text-sm font-semibold text-destructive underline">
                    Quitar la versión en {LOCALE_NAMES[active].toLowerCase()}
                  </button>
                )}
              </>
            )}
          </Panel>
        </div>

        <aside className="space-y-6">
          {seoInput && <SeoPanel input={seoInput} url={`${web}${path}`} />}

          <Panel className="space-y-4 p-5 text-sm">
            <h2 className="text-lg font-bold">Publicación</h2>
            <Field id="publishedAt" label="Fecha de publicación" hint="Vacía: al publicar. Una fecha futura la programa.">
              {(aria) => (
                <TextInput
                  {...aria}
                  type="datetime-local"
                  value={form.publishedAt}
                  onChange={(e) => updateForm({ publishedAt: e.target.value })}
                />
              )}
            </Field>
            <label className="flex min-h-11 cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                className="mt-1 size-4 accent-primary"
                checked={form.showInPrivate}
                onChange={(e) => updateForm({ showInPrivate: e.target.checked })}
              />
              <span>
                <span className="block font-semibold">Mostrar en «Novedades»</span>
                <span className="block text-muted-foreground">
                  En el inicio de los usuarios con sesión que practican alguno de sus deportes.
                </span>
              </span>
            </label>
          </Panel>

          <Panel className="space-y-4 p-5 text-sm">
            <h2 className="text-lg font-bold">Clasificación</h2>
            <Field id="category" label="Categoría">
              {(aria) => (
                <select
                  {...aria}
                  className={inputClass}
                  value={form.category}
                  onChange={(e) => updateForm({ category: e.target.value as ArticleCategory })}
                >
                  {ARTICLE_CATEGORIES.map((category) => (
                    <option key={category} value={category}>
                      {CATEGORY_LABELS[category]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <fieldset className="space-y-2">
              <legend className="font-semibold">Deportes</legend>
              <div className="flex flex-wrap gap-2">
                {SPORT_SLUGS.map((sport) => {
                  const on = form.sports.includes(sport);
                  return (
                    <button
                      key={sport}
                      type="button"
                      aria-pressed={on}
                      onClick={() => updateForm({ sports: toggleSport(form.sports, sport, SPORT_SLUGS) })}
                      className={cn(
                        'inline-flex min-h-9 items-center rounded-full border px-3 text-sm font-semibold',
                        on ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:bg-secondary'
                      )}
                    >
                      {SPORT_LABEL[sport]}
                    </button>
                  );
                })}
              </div>
              <p className="text-muted-foreground">
                {form.sports.length ? 'Sale al filtrar por esos deportes.' : 'Ninguno: noticia general, sale en todos los deportes.'}
              </p>
            </fieldset>
          </Panel>

          <ArticleImages articleId={article.id} images={article.images} cover={article.coverImage} onChanged={onReload} />

          {article.coverImage && (
            <Panel className="p-5 text-sm">
              <Field
                id="coverCredit"
                label="Crédito de la portada"
                hint="Autor y licencia si la foto no es vuestra, p. ej. «Ana Pérez · CC BY-SA 4.0 · Wikimedia Commons». La web muestra «Foto: …»."
              >
                {(aria) => (
                  <TextInput
                    {...aria}
                    value={form.coverCredit}
                    maxLength={ARTICLE_LIMITS.coverCreditMax}
                    onChange={(e) => updateForm({ coverCredit: e.target.value })}
                  />
                )}
              </Field>
            </Panel>
          )}

          <Panel className="space-y-3 border-destructive/40 p-5">
            <h2 className="text-lg font-bold text-destructive">Zona peligrosa</h2>
            <p className="text-sm text-muted-foreground">Se borra para siempre, con sus imágenes. Sus URL dejan de existir.</p>
            <Button variant="danger" className="w-full" onClick={() => setDeleting(true)}>
              <Trash2 aria-hidden="true" />
              Borrar noticia
            </Button>
          </Panel>
        </aside>
      </div>

      <ConfirmDialog
        open={confirmTranslate}
        onOpenChange={setConfirmTranslate}
        title={`¿Sustituir la versión en ${LOCALE_NAMES[active].toLowerCase()}?`}
        description={`Se reemplazan sus textos por la traducción automática de la versión en ${LOCALE_NAMES[other].toLowerCase()}. No se guarda hasta que pulses Guardar.`}
        confirmText="Traducir"
        cancelText="Cancelar"
        onConfirm={() => void translate()}
      />
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title="¿Borrar esta noticia?"
        description="Se borra en todos los idiomas, con sus imágenes. No se puede deshacer."
        confirmText="Borrar"
        cancelText="Cancelar"
        variant="destructive"
        onConfirm={() => void remove()}
      />
    </>
  );
}
