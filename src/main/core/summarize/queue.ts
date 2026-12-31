// Hàng đợi tóm tắt duy nhất: lấy nội dung, gọi LLM, kiểm tra và lưu tin ngắn
// (contracts/connectors.md "Lỗi LLM và hàng đợi", data-model.md "Trạng thái").

import type { ArticleStatus } from '../../../shared/article'
import type { SummaryStatus, SummaryProgress } from '../../../shared/brief'
import type { CrawlTrigger } from '../../../shared/crawl'
import type { SummaryStopReason } from '../../../shared/llm'
import type { ArticlesRepo } from '../../db/articles-repo'
import type { BriefsRepo } from '../../db/briefs-repo'
import type { CrawlRunsRepo } from '../../db/crawl-runs-repo'
import type { SettingsRepo } from '../../db/settings-repo'
import type { Logger } from '../../logging'
import type { ContentService } from '../content/content-service'
import { AppError, LlmError } from '../errors'
import type { LlmConnector } from '../ports'
import { buildOutputSchema, parseOutput } from './output-schema'
import { buildPrompt, MIN_CONTENT_CHARS } from './prompt'

const MINUTE = 60_000
const RETRY_DELAYS_MS = [MINUTE, 2 * MINUTE, 4 * MINUTE]
/** Tổng thời gian chờ liên tiếp; một bài thành công đặt lại bộ đếm. */
const MAX_WAIT_MS = 10 * MINUTE

export interface SummaryQueueOptions {
  articles: ArticlesRepo
  briefs: BriefsRepo
  settings: SettingsRepo
  runs: Pick<CrawlRunsRepo, 'setSummaryStopReason'>
  content: Pick<ContentService, 'fetch'>
  /** Phương thức đang chọn, hoặc null nếu chưa dùng được. */
  llm(): LlmConnector | null
  logger: Logger
  onProgress(progress: SummaryProgress): void
  onStopped(reason: SummaryStopReason): void
  onArticlesChanged(ids: number[]): void
}

interface Job {
  articleId: number
  /** Quyết định việc nào chạy tiếp khi đóng cửa sổ (contracts/background-run.md). */
  origin: CrawlTrigger
  runId: number | undefined
  invalidOutputs: number
}

interface Active {
  job: Job
  controller: AbortController
  /** Trạng thái để trả bài về khi hàng đợi dừng, bị hủy hoặc phải chờ. */
  previous?: { status: ArticleStatus; reason: string | null }
  requeued?: boolean
}

export function createSummaryQueue(options: SummaryQueueOptions) {
  const { articles, briefs, settings, runs, content, logger } = options

  let queue: Job[] = []
  const active = new Map<number, Active>()
  const refetching = new Map<number, AbortController>()
  const waiters: (() => void)[] = []
  let done = 0
  let total = 0
  let timer: NodeJS.Timeout | undefined
  let retryAt: number | null = null
  let waits = 0
  let waitedMs = 0
  let stopReason: SummaryStopReason | null = null

  const busy = () => queue.length > 0 || active.size > 0 || refetching.size > 0
  const report = () => options.onProgress({ done, total, retryAt })

  function setStatus(id: number, status: ArticleStatus, reason: string | null): void {
    articles.setStatus(id, status, reason)
    options.onArticlesChanged([id])
  }

  function restore({ job, previous }: Active): void {
    if (previous) setStatus(job.articleId, previous.status, previous.reason)
  }

  /** Đặt lại bộ đếm khi hết việc. */
  function settle(): void {
    if (queue.length || active.size) return
    clearTimeout(timer)
    timer = undefined
    retryAt = null
    done = total = waits = waitedMs = 0
    if (!busy()) for (const resolve of waiters.splice(0)) resolve()
  }

  /** Bỏ các việc khớp `matches`; bài đang xử lý về trạng thái trước đó ngay. */
  function drop(matches: (job: Job) => boolean): void {
    for (const [id, entry] of active) {
      if (!matches(entry.job)) continue
      active.delete(id)
      entry.controller.abort()
      restore(entry)
    }
    queue = queue.filter((job) => !matches(job))
    total = done + queue.length + active.size
  }

  function stop(reason: SummaryStopReason): void {
    const jobs = [...queue, ...[...active.values()].map((entry) => entry.job)]
    drop(() => true)
    for (const runId of new Set(jobs.map((job) => job.runId))) {
      if (runId !== undefined) runs.setSummaryStopReason(runId, reason)
    }
    stopReason = reason
    options.onStopped(reason)
    settle()
    report()
  }

  function requeue(entry: Active): void {
    entry.requeued = true
    queue.unshift(entry.job)
  }

  function handleFailure(entry: Active, error: unknown): void {
    const { job, previous } = entry
    const code = error instanceof LlmError ? error.code : 'internal'

    if (code === 'rate_limited' || code === 'unavailable') {
      // Bài khác đang chạy song song đã đặt giờ chờ thì không tính thêm.
      if (!timer) {
        const delay =
          (error as LlmError).retryAfterMs ?? RETRY_DELAYS_MS[waits] ?? RETRY_DELAYS_MS.at(-1)!
        if (waitedMs + delay > MAX_WAIT_MS) return stop(code)
        waits++
        waitedMs += delay
        retryAt = Date.now() + delay
        timer = setTimeout(() => {
          timer = undefined
          retryAt = null
          report()
          pump()
        }, delay)
      }
      restore(entry)
      requeue(entry)
      return
    }

    if (code === 'invalid_output' && job.invalidOutputs++ === 0) {
      restore(entry)
      requeue(entry)
      return
    }

    if (code === 'invalid_output' || code === 'refused' || code === 'internal') {
      if (code === 'internal') {
        logger.error('Lỗi khi tóm tắt', {
          articleId: job.articleId,
          error: error instanceof Error ? error : String(error),
        })
      }
      // Tạo lại thất bại giữ tin cũ.
      const hasBrief = articles.getForSummary(job.articleId)?.hasBrief
      setStatus(job.articleId, hasBrief ? 'summarized' : 'failed', code)
      return
    }

    logger.warn('Hàng đợi tóm tắt dừng', { code, previousStatus: previous?.status })
    stop(code)
  }

  async function summarize(entry: Active): Promise<void> {
    const { signal } = entry.controller
    const { articleId } = entry.job
    let article = articles.getForSummary(articleId)
    if (!article) return
    const status = article.status === 'summarizing' ? 'pending' : article.status
    entry.previous = {
      status: article.hasBrief ? 'summarized' : status,
      reason: article.statusReason,
    }
    setStatus(articleId, 'summarizing', null)

    try {
      if (article.fullContent === null && article.contentFailure === null) {
        await content.fetch(article, signal)
        signal.throwIfAborted()
        article = articles.getForSummary(articleId)!
      }
      const text = (article.fullContent ?? article.feedContent).trim()
      if (text.length < MIN_CONTENT_CHARS) {
        setStatus(articleId, article.hasBrief ? 'summarized' : 'insufficient', null)
        return
      }

      const llm = options.llm()
      if (!llm) return stop('not_configured')
      const current = settings.get()
      const template = settings.getTemplate()
      const prompt = buildPrompt({
        template,
        language: current['summary.language'],
        article: { ...article, content: text },
      })
      const response = await llm.generate(
        {
          system: prompt.system,
          content: prompt.content,
          schema: buildOutputSchema(template),
          model: current['llm.model'],
          effort: current['llm.effort'],
        },
        signal,
      )
      signal.throwIfAborted()
      const fields = parseOutput(template, response.output)
      if (!fields) throw new LlmError('invalid_output', 'Đầu ra không đúng template.')

      briefs.save(articleId, {
        fields,
        language: current['summary.language'],
        method: llm.id,
        model: response.model,
        effort: current['llm.effort'],
        contentKind: article.fullContent === null ? 'feed' : 'full',
        truncated: prompt.truncated,
        createdAt: Date.now(),
      })
      setStatus(articleId, 'summarized', null)
      waits = waitedMs = 0
    } catch (error) {
      // Bị hủy thì `drop` đã trả bài về trạng thái cũ, và database có thể đã đóng.
      if (!signal.aborted) handleFailure(entry, error)
    }
  }

  function pump(): void {
    const limit = options.llm()?.concurrency ?? 1
    while (!timer && queue.length && active.size < limit) {
      const job = queue.shift()!
      const entry: Active = { job, controller: new AbortController() }
      active.set(job.articleId, entry)
      void summarize(entry)
        .catch((error: unknown) => {
          logger.error('Hàng đợi tóm tắt gặp lỗi', {
            articleId: job.articleId,
            error: error instanceof Error ? error : String(error),
          })
        })
        .finally(() => {
          // Đã bị bỏ khỏi hàng đợi.
          if (active.get(job.articleId) !== entry) return
          active.delete(job.articleId)
          if (!entry.requeued) done++
          report()
          pump()
          settle()
        })
    }
  }

  function enqueue(ids: readonly number[], origin: CrawlTrigger, runId?: number): number {
    const added = ids.filter((id) => !active.has(id) && !queue.some((job) => job.articleId === id))
    if (!added.length) return 0
    stopReason = null
    queue.push(...added.map((articleId) => ({ articleId, origin, runId, invalidOutputs: 0 })))
    total += added.length
    report()
    pump()
    return added.length
  }

  function requireLlm(): void {
    if (!options.llm()) {
      throw new AppError(
        'LLM_NOT_CONFIGURED',
        'Chưa cấu hình LLM. Chọn phương thức ở màn hình Cài đặt.',
      )
    }
  }

  function find(id: number) {
    const article = articles.getForSummary(id)
    if (!article) throw new AppError('NOT_FOUND', 'Không tìm thấy bài viết.')
    return article
  }

  return {
    status: (): SummaryStatus => ({
      current: queue.length || active.size ? { done, total, retryAt } : null,
      stopReason,
    }),

    countPending: () => articles.countPending(),

    /** Tóm tắt, thử lại hoặc tạo lại một bài. */
    run(articleId: number): void {
      requireLlm()
      find(articleId)
      enqueue([articleId], 'manual')
    },

    /** Trả về số bài vừa đưa vào hàng đợi, không vượt quá `limit`. */
    runAllPending(limit: number): number {
      requireLlm()
      return enqueue(articles.pendingIds(limit), 'manual')
    },

    /** Lấy lại toàn văn; thành công thì tạo lại tin ngắn, thất bại giữ nguyên tin đang có (FR-017). */
    refetch(articleId: number): void {
      const article = find(articleId)
      if (refetching.has(articleId) || active.has(articleId)) return
      const controller = new AbortController()
      refetching.set(articleId, controller)
      void content
        .fetch(article, controller.signal)
        .then((fetched) => {
          if (controller.signal.aborted) return
          options.onArticlesChanged([articleId])
          if (fetched && options.llm()) enqueue([articleId], 'manual')
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return
          logger.error('Không lấy lại được toàn văn', {
            articleId,
            error: error instanceof Error ? error : String(error),
          })
        })
        .finally(() => {
          refetching.delete(articleId)
          settle()
        })
    },

    /** Gọi khi một lần crawl đọc xong các feed: tóm tắt tự động các bài mới nhất (FR-023, FR-024). */
    afterCrawl(runId: number, trigger: CrawlTrigger, newIds: readonly number[]): void {
      const current = settings.get()
      if (!current['summary.auto'] || !newIds.length) return
      if (!options.llm()) {
        runs.setSummaryStopReason(runId, 'not_configured')
        stopReason = 'not_configured'
        options.onStopped('not_configured')
        return
      }
      enqueue(articles.newestPending(newIds, current['summary.maxPerCrawl']), trigger, runId)
    },

    /** Dừng ngay mọi việc, hoặc chỉ việc của `origin`. */
    cancel(origin?: CrawlTrigger): void {
      for (const controller of refetching.values()) controller.abort()
      refetching.clear()
      drop((job) => !origin || job.origin === origin)
      // Việc đang chạy vừa bị bỏ không còn tự gọi `pump` khi kết thúc.
      pump()
      settle()
      report()
    },

    idle: (): Promise<void> =>
      busy() ? new Promise((resolve) => waiters.push(resolve)) : Promise.resolve(),
  }
}
export type SummaryQueue = ReturnType<typeof createSummaryQueue>
