import { CONTENT_KINDS } from '../../../shared/brief'
import type { Migration } from '../migrate'

export const briefsSettings: Migration = {
  version: 2,
  up(db) {
    db.exec(`
      CREATE TABLE briefs (
        article_id INTEGER PRIMARY KEY REFERENCES articles (id),
        fields TEXT NOT NULL,
        language TEXT NOT NULL,
        method TEXT NOT NULL,
        model TEXT NOT NULL,
        effort TEXT NOT NULL,
        content_kind TEXT NOT NULL CHECK (content_kind IN (${CONTENT_KINDS.map((kind) => `'${kind}'`).join(', ')})),
        truncated INTEGER NOT NULL CHECK (truncated IN (0, 1)),
        created_at INTEGER NOT NULL
      ) STRICT;

      CREATE TABLE settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      ) STRICT;

      CREATE TABLE secrets (
        name TEXT PRIMARY KEY,
        ciphertext BLOB NOT NULL
      ) STRICT;

      CREATE TABLE host_states (
        host TEXT PRIMARY KEY,
        consecutive_blocks INTEGER NOT NULL DEFAULT 0,
        paused_until INTEGER
      ) STRICT;
    `)
  },
}
