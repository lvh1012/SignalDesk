// Bật, tắt lịch crawl và giữ task khớp với cài đặt (FR-006 đến FR-008).

import type { Settings } from '../../../shared/settings'
import type { SettingsRepo } from '../../db/settings-repo'
import { SchedulerError } from '../errors'
import type { SchedulerConnector } from '../ports'

export interface ScheduleServiceOptions {
  settings: SettingsRepo
  /** Không có trên hệ điều hành chưa hỗ trợ lịch. */
  scheduler: SchedulerConnector | undefined
  /** Lệnh mà task phải gọi; đổi khi ứng dụng được chuyển chỗ. */
  appPath: string
}

export function createScheduleService({ settings, scheduler, appPath }: ScheduleServiceOptions) {
  // Các thao tác với task chạy lần lượt, để lựa chọn sau cùng của người dùng thắng.
  let tail: Promise<unknown> = Promise.resolve()
  function inTurn<T>(task: () => Promise<T>): Promise<T> {
    const result = tail.then(task)
    tail = result.catch(() => {})
    return result
  }

  async function enable(intervalMinutes: number): Promise<void> {
    if (!scheduler) throw new SchedulerError('Hệ điều hành này chưa có lịch chạy nền.')
    await scheduler.enable(intervalMinutes)
    settings.setTaskPath(appPath)
  }

  return {
    available: scheduler !== undefined,
    enabled: (): boolean => settings.get()['schedule.enabled'],
    /** Gỡ task còn sót khi lịch đã tắt. */
    remove: (): Promise<void> => inTurn(async () => scheduler?.disable()),

    /** Cập nhật task trước rồi mới lưu, để task thất bại thì cài đặt giữ nguyên. */
    update: (patch: Partial<Settings>): Promise<void> =>
      inTurn(async () => {
        const current = settings.get()
        const next = { ...current, ...patch }
        const touched =
          patch['schedule.enabled'] !== undefined ||
          patch['schedule.intervalMinutes'] !== undefined
        if (touched && next['schedule.enabled']) await enable(next['schedule.intervalMinutes'])
        else if (touched && current['schedule.enabled']) await scheduler?.disable()
        settings.update(patch)
      }),

    /** Gọi khi mở giao diện: ghi lại task khi đường dẫn ứng dụng đổi hoặc task đã mất. */
    sync: (): Promise<void> =>
      inTurn(async () => {
        const current = settings.get()
        if (!scheduler || !current['schedule.enabled']) return
        if (settings.getTaskPath() === appPath && (await scheduler.isEnabled())) return
        await enable(current['schedule.intervalMinutes'])
      }),
  }
}
export type ScheduleService = ReturnType<typeof createScheduleService>
