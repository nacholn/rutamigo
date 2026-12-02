'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import type { AdminArticleDetail } from '@rutamigo/config';
import { toast } from '@rutamigo/ui';
import { ArticleEditor } from '@/components/articles/ArticleEditor';
import { Panel } from '@/components/ui';
import { adminApi } from '@/lib/api';

/** Edit one news article (both languages, translation, images, SEO, publishing). */
export default function ArticlePage() {
  const { id } = useParams<{ id: string }>();
  const [article, setArticle] = useState<AdminArticleDetail | null>(null);
  const [notFound, setNotFound] = useState(false);

  const load = useCallback(async () => {
    const result = await adminApi<AdminArticleDetail>(`/api/webadmin/articles/${id}`);
    if (result.ok) return setArticle(result.data);
    if (result.status === 404) return setNotFound(true);
    toast.error(result.error);
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (notFound) {
    return (
      <Panel className="p-8 text-center">
        <p className="mb-4 font-semibold">No existe esta noticia.</p>
        <Link href="/articles" className="font-semibold text-primary hover:underline">
          Volver a noticias
        </Link>
      </Panel>
    );
  }
  if (!article) return <p className="text-muted-foreground">Cargando…</p>;
  return <ArticleEditor article={article} onChange={setArticle} onReload={() => void load()} />;
}
