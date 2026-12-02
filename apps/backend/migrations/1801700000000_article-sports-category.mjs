/* eslint-disable camelcase */

/**
 * Rutamigo — classify news by sport and category, and credit the cover photo.
 * See docs/features/FEATURE_ARTICLES.md.
 *
 * - articles.category: competition | event | club | general (default general).
 * - article_sports: bridge to the sport catalogue (an article can be about several sports).
 *   No rows = a general article, shown for every sport.
 * - articles.cover_credit: author and licence of the cover photo («Autor · CC BY-SA 4.0 ·
 *   Wikimedia Commons»); the web prefixes «Foto:» / «Photo:».
 */

export const shorthands = undefined;

export const up = async (pgm) => {
  pgm.addColumns('articles', {
    category: {
      type: 'varchar(20)',
      notNull: true,
      default: 'general',
      check: "category IN ('competition', 'event', 'club', 'general')",
    },
    cover_credit: { type: 'varchar(300)', comment: 'Author and licence of the cover photo' },
  });
  pgm.createIndex('articles', ['status', 'type', 'category', { name: 'published_at', sort: 'DESC' }], {
    name: 'articles_status_type_category_published_idx',
  });

  pgm.createTable(
    'article_sports',
    {
      article_id: { type: 'uuid', notNull: true, references: 'articles(id)', onDelete: 'CASCADE' },
      sport: { type: 'varchar(30)', notNull: true, references: 'sports(slug)' },
    },
    { constraints: { primaryKey: ['article_id', 'sport'] } }
  );
  pgm.createIndex('article_sports', ['sport', 'article_id']);
};

export const down = async (pgm) => {
  pgm.dropTable('article_sports');
  pgm.dropIndex('articles', [], { name: 'articles_status_type_category_published_idx' });
  pgm.dropColumns('articles', ['category', 'cover_credit']);
};
