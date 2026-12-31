// Bảng `articles`. Hai ràng buộc duy nhất bảo đảm chống trùng (FR-018 đến FR-020).

import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import type {
  ArticleDetail,
  ArticleFilter,
  ArticleItem,
  ArticlePage,
  ArticleStatus,
  ContentFailure,
} from '../../shared/article'
import type { FeedItem } from '../core/ports'
import { createBriefsRepo } from './briefs-repo'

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

/** Bài kèm những gì việc lấy nội dung và tóm tắt cần. */
export interface SummaryArticle {
  id: number
  url: string | null
  title: string
  sourceName: string
  feedUrl: string
  publishedAt: number
  feedContent: string
  fullContent: string | null
  contentFailure: ContentFailure | null
  status: ArticleStatus
  statusReason: string | null
  hasBrief: boolean
}

/** Tiêu đề thay thế khi feed không ghi. */
export const NO_TITLE = '(Không có tiêu đề)'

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
  const briefs = createBriefsRepo(db)
  const ids = (sql: string, ...values: SQLInputValue[]) =>
    db
      .prepare(sql)
      .all(...values)
      .map((row) => Number(row['id']))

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
            article.title || NO_TITLE,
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
          brief: briefs.get(id),
        }
      )
    },

    getForSummary(id: number): SummaryArticle | undefined {
      const row = db
        .prepare(
          `SELECT ${COLUMNS}, s.feed_url, a.url, a.feed_content, a.full_content, a.content_failure,
             a.status_reason,
             EXISTS (SELECT 1 FROM briefs b WHERE b.article_id = a.id) AS has_brief
           ${FROM} WHERE a.id = ?`,
        )
        .get(id) as unknown as (DetailRow & { feed_url: string; has_brief: number }) | undefined
      return (
        row && {
          id: row.id,
          url: row.url,
          title: row.title,
          sourceName: row.source_name,
          feedUrl: row.feed_url,
          publishedAt: row.published_at,
          feedContent: row.feed_content,
          fullContent: row.full_content,
          contentFailure: row.content_failure,
          status: row.status,
          statusReason: row.status_reason,
          hasBrief: row.has_brief === 1,
        }
      )
    },

    setStatus(id: number, status: ArticleStatus, reason: string | null): void {
      db.prepare('UPDATE articles SET status = ?, status_reason = ? WHERE id = ?').run(
        status,
        reason,
        id,
      )
    },

    setFullContent(id: number, content: string): void {
      db.prepare('UPDATE articles SET full_content = ?, content_failure = NULL WHERE id = ?').run(
        content,
        id,
      )
    },

    /** Giữ nguyên toàn văn đã có: lấy lại thất bại không làm mất nội dung. */
    setContentFailure(id: number, failure: ContentFailure): void {
      db.prepare('UPDATE articles SET content_failure = ? WHERE id = ?').run(failure, id)
    },

    /** Trong số `candidates`, các bài chưa tóm tắt mới nhất. */
    newestPending(candidates: readonly number[], limit: number): number[] {
      return ids(
        `SELECT id FROM articles WHERE status = 'pending'
           AND id IN (SELECT value FROM json_each(?))
         ORDER BY published_at DESC, id DESC LIMIT ?`,
        JSON.stringify(candidates),
        limit,
      )
    },

    /** Mới nhất trước. */
    pendingIds: (limit: number) =>
      ids(
        `SELECT id FROM articles WHERE status = 'pending' ORDER BY published_at DESC, id DESC LIMIT ?`,
        limit,
      ),

    countPending: () =>
      Number(
        db.prepare(`SELECT count(*) AS total FROM articles WHERE status = 'pending'`).get()?.[
          'total'
        ],
      ),

    /** Gọi lúc khởi động: bài `summarizing` còn sót là của lần chạy đã bị ngắt. */
    recoverInterrupted(): void {
      db.exec(
        `UPDATE articles SET status = CASE
           WHEN EXISTS (SELECT 1 FROM briefs b WHERE b.article_id = articles.id) THEN 'summarized'
           ELSE 'pending' END
         WHERE status = 'summarizing'`,
      )
    },
  }
}
export type ArticlesRepo = ReturnType<typeof createArticlesRepo>
