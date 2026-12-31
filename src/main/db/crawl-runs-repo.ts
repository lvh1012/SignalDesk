// Bảng `crawl_runs`.

import type { DatabaseSync } from 'node:sqlite'
import type { CrawlRun, CrawlTrigger, SourceFailure } from '../../shared/crawl'
import type { SummaryStopReason } from '../../shared/llm'

const KEPT_RUNS = 200

interface Row {
  id: number
  trigger: CrawlTrigger
  state: CrawlRun['state']
  started_at: number
  finished_at: number | null
  new_count: number
  duplicate_count: number
  skipped_count: number
  source_errors: string
  summary_stop_reason: CrawlRun['summaryStopReason']
}

const toRun = (row: Row): CrawlRun => ({
  id: row.id,
  trigger: row.trigger,
  state: row.state,
  startedAt: row.started_at,
  finishedAt: row.finished_at,
  newCount: row.new_count,
  duplicateCount: row.duplicate_count,
  skippedCount: row.skipped_count,
  sourceErrors: JSON.parse(row.source_errors) as SourceFailure[],
  summaryStopReason: row.summary_stop_reason,
})

export interface CrawlResult {
  state: 'completed' | 'interrupted'
  newCount: number
  duplicateCount: number
  skippedCount: number
  sourceErrors: SourceFailure[]
}

export function createCrawlRunsRepo(db: DatabaseSync) {
  return {
    start(trigger: CrawlTrigger, at: number): number {
      const result = db
        .prepare(`INSERT INTO crawl_runs ("trigger", state, started_at) VALUES (?, 'running', ?)`)
        .run(trigger, at)
      db.prepare(
        'DELETE FROM crawl_runs WHERE id <= (SELECT id FROM crawl_runs ORDER BY id DESC LIMIT 1 OFFSET ?)',
      ).run(KEPT_RUNS)
      return Number(result.lastInsertRowid)
    },
    finish(id: number, result: CrawlResult, at: number): void {
      db.prepare(
        `UPDATE crawl_runs SET state = ?, finished_at = ?, new_count = ?, duplicate_count = ?,
           skipped_count = ?, source_errors = ? WHERE id = ?`,
      ).run(
        result.state,
        at,
        result.newCount,
        result.duplicateCount,
        result.skippedCount,
        JSON.stringify(result.sourceErrors),
        id,
      )
    },
    setSummaryStopReason(id: number, reason: SummaryStopReason): void {
      db.prepare('UPDATE crawl_runs SET summary_stop_reason = ? WHERE id = ?').run(reason, id)
    },
    /** Gọi lúc khởi động: bản ghi `running` còn sót là của lần chạy đã bị ngắt. */
    interruptRunning(at: number): void {
      db.prepare(
        `UPDATE crawl_runs SET state = 'interrupted', finished_at = ? WHERE state = 'running'`,
      ).run(at)
    },
    /** Mới nhất đứng đầu. */
    recent(limit: number): CrawlRun[] {
      const rows = db.prepare('SELECT * FROM crawl_runs ORDER BY id DESC LIMIT ?').all(limit)
      return (rows as unknown as Row[]).map(toRun)
    },
  }
}
export type CrawlRunsRepo = ReturnType<typeof createCrawlRunsRepo>
