import { beforeEach, describe, expect, it } from 'vitest'
import { SchedulerError } from '../../src/main/core/errors'
import type { SchedulerConnector } from '../../src/main/core/ports'
import { createScheduleService } from '../../src/main/core/settings/schedule-service'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrate'
import { migrations } from '../../src/main/db/migrations'
import { createSettingsRepo, type SettingsRepo } from '../../src/main/db/settings-repo'
import { fakeScheduler } from '../fixtures/scheduler'

let settings: SettingsRepo
let scheduler: ReturnType<typeof fakeScheduler>

beforeEach(() => {
  const db = openDatabase(':memory:')
  migrate(db, migrations)
  settings = createSettingsRepo(db)
  scheduler = fakeScheduler()
})

const service = (appPath = 'SignalDesk.exe', connector: SchedulerConnector | undefined = scheduler) =>
  createScheduleService({ settings, scheduler: connector, appPath })

describe('dịch vụ lịch', () => {
  it('bật, đổi chu kỳ và tắt đều cập nhật task', async () => {
    const schedule = service()
    await schedule.update({ 'schedule.enabled': true })
    await schedule.update({ 'schedule.intervalMinutes': 30 })
    await schedule.update({ 'summary.auto': false })
    await schedule.update({ 'schedule.enabled': false })
    // Đang tắt thì đổi chu kỳ chỉ lưu lại.
    await schedule.update({ 'schedule.intervalMinutes': 45 })

    expect(scheduler.enable.mock.calls).toEqual([[60], [30]])
    expect(scheduler.disable).toHaveBeenCalledOnce()
    expect(settings.get()).toMatchObject({
      'schedule.enabled': false,
      'schedule.intervalMinutes': 45,
      'summary.auto': false,
    })
  })

  it('task thất bại thì không lưu gì', async () => {
    scheduler.enable.mockRejectedValue(new SchedulerError('từ chối'))
    await expect(
      service().update({ 'schedule.enabled': true, 'summary.auto': false }),
    ).rejects.toThrow(SchedulerError)
    expect(settings.get()).toMatchObject({ 'schedule.enabled': false, 'summary.auto': true })

    scheduler.enable.mockResolvedValue()
    await service().update({ 'schedule.enabled': true })
    scheduler.disable.mockRejectedValue(new SchedulerError('từ chối'))
    await expect(service().update({ 'schedule.enabled': false })).rejects.toThrow(SchedulerError)
    expect(service().enabled()).toBe(true)
  })

  it('hệ điều hành không có lịch: không bật được, việc khác vẫn lưu', async () => {
    const schedule = createScheduleService({ settings, scheduler: undefined, appPath: 'x' })
    expect(schedule.available).toBe(false)
    await expect(schedule.update({ 'schedule.enabled': true })).rejects.toThrow(SchedulerError)
    await schedule.update({ 'schedule.enabled': false, 'summary.auto': false })
    await schedule.sync()
    await schedule.remove()
    expect(settings.get()).toMatchObject({ 'schedule.enabled': false, 'summary.auto': false })
  })

  it('sync chỉ ghi lại task khi đường dẫn ứng dụng đổi hoặc task đã mất', async () => {
    await service().sync()
    expect(scheduler.enable).not.toHaveBeenCalled()

    await service().update({ 'schedule.enabled': true })
    await service().sync()
    expect(scheduler.enable).toHaveBeenCalledOnce()

    await service('D:\\moi\\SignalDesk.exe').sync()
    await service('D:\\moi\\SignalDesk.exe').sync()
    expect(scheduler.enable).toHaveBeenCalledTimes(2)

    scheduler.isEnabled.mockResolvedValue(false)
    await service('D:\\moi\\SignalDesk.exe').sync()
    expect(scheduler.enable).toHaveBeenCalledTimes(3)
  })

  it('hai thao tác liền nhau chạy lần lượt, lựa chọn sau cùng thắng', async () => {
    const order: string[] = []
    scheduler.enable.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20))
      order.push('enable')
    })
    scheduler.disable.mockImplementation(async () => void order.push('disable'))
    const schedule = service()
    await Promise.all([
      schedule.update({ 'schedule.enabled': true }),
      schedule.update({ 'schedule.enabled': false }),
    ])

    expect(order).toEqual(['enable', 'disable'])
    expect(schedule.enabled()).toBe(false)
  })
})
