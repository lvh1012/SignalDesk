// Bảng `briefs`: mỗi bài một tin ngắn.

import type { DatabaseSync } from 'node:sqlite'
import { briefSchema, type Brief } from '../../shared/brief'

export function createBriefsRepo(db: DatabaseSync) {
  return {
    get(articleId: number): Brief | null {
      const row = db.prepare('SELECT * FROM briefs WHERE article_id = ?').get(articleId)
      if (!row) return null
      return briefSchema.parse({
        fields: JSON.parse(String(row['fields'])) as unknown,
        language: row['language'],
        method: row['method'],
        model: row['model'],
        effort: row['effort'],
        contentKind: row['content_kind'],
        truncated: row['truncated'] === 1,
        createdAt: row['created_at'],
      })
    },
    /** Một câu lệnh, nên tin cũ được thay nguyên tử. */
    save(articleId: number, brief: Brief): void {
      db.prepare(
        `INSERT OR REPLACE INTO briefs
           (article_id, fields, language, method, model, effort, content_kind, truncated, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        articleId,
        JSON.stringify(brief.fields),
        brief.language,
        brief.method,
        brief.model,
        brief.effort,
        brief.contentKind,
        Number(brief.truncated),
        brief.createdAt,
      )
    },
  }
}
export type BriefsRepo = ReturnType<typeof createBriefsRepo>
