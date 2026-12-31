// Bảng `sources`. Xóa là xóa mềm để bài viết giữ tên nguồn và khóa chống trùng.

import type { DatabaseSync } from 'node:sqlite'
import type { Source } from '../../shared/source'

interface Row {
  id: number
  name: string
  feed_url: string
  enabled: number
  last_crawled_at: number | null
  last_error: string | null
  last_warning: string | null
}

const COLUMNS = 'id, name, feed_url, enabled, last_crawled_at, last_error, last_warning'

const toSource = (row: Row): Source => ({
  id: row.id,
  name: row.name,
  feedUrl: row.feed_url,
  enabled: row.enabled === 1,
  lastCrawledAt: row.last_crawled_at,
  lastError: row.last_error,
  lastWarning: row.last_warning,
})

export function createSourcesRepo(db: DatabaseSync) {
  const select = (where: string) =>
    db.prepare(`SELECT ${COLUMNS} FROM sources WHERE deleted_at IS NULL ${where} ORDER BY id`)

  return {
    list: () => (select('').all() as unknown as Row[]).map(toSource),
    listEnabled: () => (select('AND enabled = 1').all() as unknown as Row[]).map(toSource),
    get(id: number): Source | undefined {
      const row = select('AND id = ?').get(id) as unknown as Row | undefined
      return row && toSource(row)
    },
    /** Gồm cả nguồn đã xóa. */
    findByFeedUrl(feedUrl: string): { id: number; name: string; deleted: boolean } | undefined {
      const row = db
        .prepare('SELECT id, name, deleted_at FROM sources WHERE feed_url = ?')
        .get(feedUrl)
      return (
        row && {
          id: Number(row['id']),
          name: String(row['name']),
          deleted: row['deleted_at'] !== null,
        }
      )
    },
    insert(name: string, feedUrl: string): number {
      const result = db
        .prepare('INSERT INTO sources (name, feed_url) VALUES (?, ?)')
        .run(name, feedUrl)
      return Number(result.lastInsertRowid)
    },
    restore(id: number, name: string): void {
      db.prepare(
        `UPDATE sources SET name = ?, enabled = 1, deleted_at = NULL,
           last_error = NULL, last_warning = NULL WHERE id = ?`,
      ).run(name, id)
    },
    /** Đổi địa chỉ thì kết quả crawl của địa chỉ cũ không còn đúng. */
    update(id: number, name: string, feedUrl: string): void {
      db.prepare(
        `UPDATE sources SET
           name = $name,
           last_crawled_at = CASE WHEN feed_url = $feedUrl THEN last_crawled_at END,
           last_error = CASE WHEN feed_url = $feedUrl THEN last_error END,
           last_warning = CASE WHEN feed_url = $feedUrl THEN last_warning END,
           feed_url = $feedUrl
         WHERE id = $id`,
      ).run({ id, name, feedUrl })
    },
    setEnabled(id: number, enabled: boolean): void {
      db.prepare('UPDATE sources SET enabled = ? WHERE id = ?').run(Number(enabled), id)
    },
    remove(id: number, at: number): void {
      db.prepare('UPDATE sources SET deleted_at = ? WHERE id = ?').run(at, id)
    },
    recordSuccess(id: number, at: number, warning: string | null): void {
      db.prepare(
        'UPDATE sources SET last_crawled_at = ?, last_error = NULL, last_warning = ? WHERE id = ?',
      ).run(at, warning, id)
    },
    recordFailure(id: number, at: number, error: string): void {
      db.prepare('UPDATE sources SET last_crawled_at = ?, last_error = ? WHERE id = ?').run(
        at,
        error,
        id,
      )
    },
  }
}
export type SourcesRepo = ReturnType<typeof createSourcesRepo>
