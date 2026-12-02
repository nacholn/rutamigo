/* eslint-disable camelcase */

/**
 * Rutamigo — Articles (news). See docs/features/FEATURE_ARTICLES.md.
 *
 * - articles: one row per article. Public when status = 'published' AND published_at <= NOW()
 *   (a future published_at schedules it; publishing with no date sets NOW()).
 *   show_in_private = also listed in the private home ("Novedades").
 * - article_translations: one per locale with its own slug (UNIQUE per locale), the Markdown
 *   the editor writes and the sanitised HTML rendered on save (body_html), plus per-locale SEO
 *   fields. The check already accepts 'fr' so French can come back without a migration.
 * - article_slug_redirects: old slugs of published translations → 308 to the current one.
 * - article_images: every photo uploaded for an article (cover or body), so they can be listed
 *   and their files deleted with it. Files: articles/{articleId}/{imageId}_{width}.webp.
 */

export const shorthands = undefined;

export const up = async (pgm) => {
  pgm.createTable('articles', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    type: { type: 'varchar(16)', notNull: true, check: "type IN ('news')" },
    status: {
      type: 'varchar(16)',
      notNull: true,
      default: 'draft',
      check: "status IN ('draft', 'published')",
    },
    published_at: { type: 'timestamptz', comment: 'Future = scheduled; NULL → NOW() on publish' },
    cover_image_path_base: { type: 'text', comment: 'articles/{id}/{imageId}' },
    show_in_private: { type: 'boolean', notNull: true, default: true },
    author_profile_id: { type: 'uuid', references: 'profiles(id)', onDelete: 'SET NULL' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('NOW()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('NOW()') },
  });
  pgm.createIndex('articles', ['status', 'type', { name: 'published_at', sort: 'DESC' }]);
  pgm.sql(`CREATE TRIGGER articles_updated_at BEFORE UPDATE ON articles
           FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();`);

  pgm.createTable(
    'article_translations',
    {
      article_id: { type: 'uuid', notNull: true, references: 'articles(id)', onDelete: 'CASCADE' },
      locale: { type: 'varchar(5)', notNull: true, check: "locale IN ('es', 'en', 'fr')" },
      slug: { type: 'varchar(120)', notNull: true },
      title: { type: 'varchar(160)', notNull: true },
      excerpt: { type: 'varchar(300)', notNull: true, default: '' },
      body_md: { type: 'text', notNull: true, default: '' },
      body_html: { type: 'text', notNull: true, default: '', comment: 'Rendered and sanitised on save' },
      meta_title: { type: 'varchar(70)' },
      meta_description: { type: 'varchar(170)' },
      cover_alt: { type: 'varchar(200)' },
      updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('NOW()') },
    },
    { constraints: { primaryKey: ['article_id', 'locale'] } }
  );
  pgm.addConstraint('article_translations', 'article_translations_locale_slug_key', {
    unique: ['locale', 'slug'],
  });
  pgm.sql(`CREATE TRIGGER article_translations_updated_at BEFORE UPDATE ON article_translations
           FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();`);

  pgm.createTable(
    'article_slug_redirects',
    {
      locale: { type: 'varchar(5)', notNull: true },
      old_slug: { type: 'varchar(120)', notNull: true },
      article_id: { type: 'uuid', notNull: true, references: 'articles(id)', onDelete: 'CASCADE' },
      created_at: { type: 'timestamptz', notNull: true, default: pgm.func('NOW()') },
    },
    { constraints: { primaryKey: ['locale', 'old_slug'] } }
  );

  pgm.createTable('article_images', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    article_id: { type: 'uuid', notNull: true, references: 'articles(id)', onDelete: 'CASCADE' },
    image_path_base: { type: 'text', notNull: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('NOW()') },
  });
  pgm.createIndex('article_images', ['article_id', 'created_at']);
};

export const down = async (pgm) => {
  pgm.dropTable('article_images');
  pgm.dropTable('article_slug_redirects');
  pgm.dropTable('article_translations');
  pgm.dropTable('articles');
};
