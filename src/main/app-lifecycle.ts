// Chế độ giao diện hay nền, việc khi đóng cửa sổ và khi nào thoát (contracts/background-run.md).

import type { Crawler } from './core/crawl/crawler'
import type { ScheduleService } from './core/settings/schedule-service'
import type { SummaryQueue } from './core/summarize/queue'
import type { Logger } from './logging'

export const BACKGROUND_FLAG = '--background-crawl'

/** Chromium có thể chèn thêm cờ vào dòng lệnh của lần mở thứ hai, nên chỉ xét sự có mặt. */
export const isBackgroundLaunch = (argv: readonly string[]) => argv.includes(BACKGROUND_FLAG)

export interface LifecycleOptions {
  crawler: Pick<Crawler, 'start' | 'status' | 'cancel' | 'idle'>
  queue: Pick<SummaryQueue, 'cancel' | 'idle'>
  schedule: Pick<ScheduleService, 'enabled' | 'remove'>
  /** Mở cửa sổ giao diện, hoặc đưa cửa sổ đang có lên trước. */
  showWindow(): void
  quit(exitCode: 0 | 1): void
  logger: Logger
}

export function createLifecycle(options: LifecycleOptions) {
  const { crawler, queue, schedule, quit, logger } = options
  let windowOpen = false
  /** Đã có cửa sổ thì tiến trình là giao diện: lỗi của crawl nền không thành mã thoát. */
  let shown = false
  let failed = false

  function open(): void {
    windowOpen = shown = true
    options.showWindow()
  }

  /** Lượt chạy do Task Scheduler gọi. Crawl bắt đầu ngay trong lời gọi này. */
  async function scheduledRun(): Promise<void> {
    try {
      if (!schedule.enabled()) return await schedule.remove()
      if (crawler.status()) return
      if (!(await crawler.start('scheduled').done)) failed = true
    } catch (error) {
      failed = true
      logger.error('Không chạy được lượt crawl theo lịch', {
        error: error instanceof Error ? error : String(error),
      })
    }
  }

  /** Thoát khi không còn cửa sổ, lần crawl hay việc tóm tắt nào. */
  async function quitWhenIdle(): Promise<void> {
    // Trong lúc chờ hàng đợi, một lượt theo lịch mới có thể đã bắt đầu crawl.
    do {
      await crawler.idle()
      await queue.idle()
    } while (crawler.status())
    if (!windowOpen) quit(failed && !shown ? 1 : 0)
  }

  return {
    async start(argv: readonly string[]): Promise<void> {
      if (!isBackgroundLaunch(argv)) return open()
      await scheduledRun()
      await quitWhenIdle()
    },
    secondInstance(argv: readonly string[]): void {
      if (isBackgroundLaunch(argv)) void scheduledRun()
      else open()
    },
    /** Việc `manual` dừng ngay; việc `scheduled` chạy tiếp rồi tiến trình thoát. */
    async windowClosed(): Promise<void> {
      windowOpen = false
      crawler.cancel('manual')
      queue.cancel('manual')
      await quitWhenIdle()
    },
  }
}
export type Lifecycle = ReturnType<typeof createLifecycle>
