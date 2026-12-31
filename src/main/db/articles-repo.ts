// Bảng `articles`. Hai ràng buộc duy nhất bảo đảm chống trùng (FR-018 đến FR-020).

import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import type {
  ArticleDetail,
  ArticleFilter,
  ArticleItem,
  ArticlePage,
  ContentFailure,
} from '../../shared/article'
import type { FeedItem } from '../core/ports'

/** `canonicalUrl` do lõi chuẩn hóa; phải có ít nhất `guid` hoặc `canonicalUrl`. */
export type NewArticle = FeedItem & { canonicalUrl: string | null }

interface ItemRow {
  id: number
  source_id: number
  source_name: string
  title: string
  published_at: number
  status: ArticleItem['status']
}

interface DetailRow extends ItemRow {
  url: string | null
  feed_content: string
  full_content: string | null
  content_failure: ContentFailure | null
  status_reason: string | null
}

const COLUMNS = 'a.id, a.source_id, s.name AS source_name, a.title, a.published_at, a.status'
const FROM = 'FROM articles a JOIN sources s ON s.id = a.source_id'

const toItem = (row: ItemRow): ArticleItem => ({
  id: row.id,
  sourceId: row.source_id,
  sourceName: row.source_name,
  title: row.title,
  publishedAt: row.published_at,
  status: row.status,
})

export function createArticlesRepo(db: DatabaseSync) {
  return {
    /** Chèn các bài chưa có, trong một transaction. */
    insertNew(
      sourceId: number,
      articles: readonly NewArticle[],
      discoveredAt: number,
    ): { ids: number[]; duplicates: number } {
      // Chỉ bỏ qua vi phạm ràng buộc duy nhất; lỗi khác vẫn ném ra.
      const insert = db.prepare(
        `INSERT INTO articles
           (source_id, guid, url, canonical_url, title, published_at, discovered_at, feed_content)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT DO NOTHING`,
      )
      const ids: number[] = []
      db.exec('BEGIN IMMEDIATE')
      try {
        for (const article of articles) {
          const result = insert.run(
            sourceId,
            article.guid,
            article.url,
            article.canonicalUrl,
            article.title || '(Không có tiêu đề)',
            article.publishedAt ?? discoveredAt,
            discoveredAt,
            article.content,
          )
          if (result.changes) ids.push(Number(result.lastInsertRowid))
        }
        db.exec('COMMIT')
      } catch (error) {
        if (db.isTransaction) db.exec('ROLLBACK')
        throw error
      }
      return { ids, duplicates: articles.length - ids.length }
    },

    /** Mới đến cũ, phân trang theo con trỏ. */
    list({ sourceId, status, cursor, limit }: ArticleFilter): ArticlePage {
      const where: string[] = []
      const values: SQLInputValue[] = []
      if (sourceId !== undefined) {
        where.push('a.source_id = ?')
        values.push(sourceId)
      }
      if (status !== undefined) {
        where.push('a.status = ?')
        values.push(status)
      }
      if (cursor) {
        where.push('(a.published_at, a.id) < (?, ?)')
        values.push(cursor.publishedAt, cursor.id)
      }
      // Lấy thừa một dòng để biết còn trang sau hay không.
      const rows = db
        .prepare(
          `SELECT ${COLUMNS} ${FROM}
           ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
           ORDER BY a.published_at DESC, a.id DESC LIMIT ?`,
        )
        .all(...values, limit + 1) as unknown as ItemRow[]
      const items = rows.slice(0, limit).map(toItem)
      const last = items.at(-1)
      return {
        items,
        nextCursor:
          rows.length > limit && last ? { publishedAt: last.publishedAt, id: last.id } : null,
      }
    },

    get(id: number): ArticleDetail | undefined {
      const row = db
        .prepare(
          `SELECT ${COLUMNS}, a.url, a.feed_content, a.full_content, a.content_failure,
             a.status_reason ${FROM} WHERE a.id = ?`,
        )
        .get(id) as unknown as DetailRow | undefined
      return (
        row && {
          ...toItem(row),
          url: row.url,
          content: row.full_content ?? row.feed_content,
          contentKind: row.full_content === null ? 'feed' : 'full',
          contentFailure: row.content_failure,
          statusReason: row.status_reason,
        }
      )
    },
  }
}
export type ArticlesRepo = ReturnType<typeof createArticlesRepo>
