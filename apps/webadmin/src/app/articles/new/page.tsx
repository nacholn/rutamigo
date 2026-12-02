'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { ARTICLE_LIMITS, articlePath, slugify } from '@rutamigo/config';
import { toast } from '@rutamigo/ui';
import { Button, Field, PageTitle, Panel, TextInput } from '@/components/ui';
import { adminApi } from '@/lib/api';
import { articleErrorMessage } from '@/lib/articles';

/** Step 1 of a new news article: the Spanish title. It is created as a draft and opened in the editor. */
export default function NewArticlePage() {
  const router = useRouter();
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) return setError('Escribe un título.');
    setSaving(true);
    const result = await adminApi<{ id: string }>('/api/webadmin/articles', {
      method: 'POST',
      json: { type: 'news', translations: [{ locale: 'es', title: title.trim() }] },
    });
    setSaving(false);
    if (result.ok) {
      toast.success('Borrador creado');
      return router.replace(`/articles/${result.data.id}`);
    }
    setError(articleErrorMessage(result));
  };

  return (
    <>
      <Link href="/articles" className="mb-4 inline-flex items-center gap-2 text-sm font-semibold text-primary hover:underline">
        <ArrowLeft className="size-4" aria-hidden="true" />
        Volver a noticias
      </Link>
      <PageTitle title="Nueva noticia" subtitle="Después podrás escribir el texto, traducirla al inglés y ajustar el SEO." />
      <Panel className="max-w-xl p-5">
        <form onSubmit={(e) => void submit(e)} className="space-y-4" noValidate>
          <Field
            id="article-title"
            label="Título en español"
            error={error}
            hint={title.trim() ? `URL: ${articlePath('es', 'news', slugify(title))}` : undefined}
          >
            {(aria) => (
              <TextInput
                {...aria}
                value={title}
                maxLength={ARTICLE_LIMITS.titleMax}
                onChange={(e) => {
                  setTitle(e.target.value);
                  setError(undefined);
                }}
              />
            )}
          </Field>
          <Button type="submit" loading={saving}>
            Crear borrador
          </Button>
        </form>
      </Panel>
    </>
  );
}
