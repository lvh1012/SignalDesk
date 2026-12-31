import { CONTENT_FAILURES, ARTICLE_STATUSES } from '../../../shared/article'
import { CRAWL_STATES, CRAWL_TRIGGERS } from '../../../shared/crawl'
import type { Migration } from '../migrate'

const list = (values: readonly string[]) => values.map((value) => `'${value}'`).join(', ')

export const sourcesArticles: Migration = {
  version: 1,
  up(db) {
    db.exec(`
      CREATE TABLE sources (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        feed_url TEXT NOT NULL UNIQUE,
        enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
        last_crawled_at INTEGER,
        last_error TEXT,
        last_warning TEXT,
        deleted_at INTEGER
      ) STRICT;

      CREATE TABLE articles (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        source_id INTEGER NOT NULL REFERENCES sources (id),
        guid TEXT,
        url TEXT,
        canonical_url TEXT UNIQUE,
        title TEXT NOT NULL,
        published_at INTEGER NOT NULL,
        discovered_at INTEGER NOT NULL,
        feed_content TEXT NOT NULL,
        full_content TEXT,
        content_failure TEXT CHECK (content_failure IN (${list(CONTENT_FAILURES)})),
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN (${list(ARTICLE_STATUSES)})),
        status_reason TEXT,
        UNIQUE (source_id, guid),
        CHECK (guid IS NOT NULL OR canonical_url IS NOT NULL)
      ) STRICT;
      CREATE INDEX articles_published ON articles (published_at DESC);
      CREATE INDEX articles_source_published ON articles (source_id, published_at);
      CREATE INDEX articles_status_published ON articles (status, published_at);

      CREATE TABLE crawl_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        "trigger" TEXT NOT NULL CHECK ("trigger" IN (${list(CRAWL_TRIGGERS)})),
        state TEXT NOT NULL CHECK (state IN (${list(CRAWL_STATES)})),
        started_at INTEGER NOT NULL,
        finished_at INTEGER,
        new_count INTEGER NOT NULL DEFAULT 0,
        duplicate_count INTEGER NOT NULL DEFAULT 0,
        skipped_count INTEGER NOT NULL DEFAULT 0,
        source_errors TEXT NOT NULL DEFAULT '[]',
        summary_stop_reason TEXT
      ) STRICT;
    `)
  },
}
