import { existsSync, readFileSync } from 'node:fs'
import { XMLParser, XMLValidator } from 'fast-xml-parser'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createWindowsTaskScheduler,
  TASK_NAME,
} from '../../src/main/connectors/scheduler-windows'
import { SchedulerError } from '../../src/main/core/errors'

const COMMAND = 'C:\\Users\\Tí & Tèo\\AppData\\Local\\Programs\\SignalDesk\\SignalDesk.exe'
const ARGS = ["D:\\dự án <1>\\app's", '--background-crawl']

function fakeSchtasks(failing: string[] = []) {
  const calls: string[][] = []
  let file = ''
  let written = Buffer.alloc(0)
  const run = async (args: readonly string[]) => {
    calls.push([...args])
    if (args[0] === '/create') {
      file = args[2]!
      written = readFileSync(file)
    }
    if (failing.includes(args[0]!)) throw new Error(`Command failed: schtasks ${args[0]}`)
  }
  return { calls, run, file: () => file, written: () => written }
}

const create = (failing?: string[]) => {
  const schtasks = fakeSchtasks(failing)
  const scheduler = createWindowsTaskScheduler({
    command: COMMAND,
    args: ARGS,
    schtasks: schtasks.run,
  })
  return { schtasks, scheduler }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 31, 23, 50, 0))
})
afterEach(() => {
  vi.useRealTimers()
})

describe('connector windows-task', () => {
  it('ghi task bằng XML với mọi thiết lập của contract', async () => {
    const { schtasks, scheduler } = create()
    await scheduler.enable(15)

    expect(schtasks.calls).toEqual([
      ['/create', '/xml', schtasks.file(), '/tn', TASK_NAME, '/f'],
    ])
    expect(TASK_NAME).toBe('SignalDesk\\Background Crawl')
    // schtasks đòi UTF-16 kèm BOM.
    expect([...schtasks.written().subarray(0, 2)]).toEqual([0xff, 0xfe])
    const xml = schtasks.written().subarray(2).toString('utf16le')
    expect(XMLValidator.validate(xml)).toBe(true)
    const { Task } = new XMLParser({ parseTagValue: false, ignoreAttributes: false }).parse(xml)

    expect(Task.Triggers.TimeTrigger).toEqual({
      // Lặp vô hạn: không có Duration.
      Repetition: { Interval: 'PT15M' },
      // Giờ địa phương, lần đầu sau một chu kỳ.
      StartBoundary: '2027-01-01T00:05:00',
    })
    expect(Task.Principals.Principal).toMatchObject({
      LogonType: 'InteractiveToken',
      RunLevel: 'LeastPrivilege',
    })
    expect(Task.Settings).toEqual({
      MultipleInstancesPolicy: 'Parallel',
      DisallowStartIfOnBatteries: 'false',
      StopIfGoingOnBatteries: 'false',
      StartWhenAvailable: 'true',
      WakeToRun: 'false',
      ExecutionTimeLimit: 'PT0S',
      Priority: '4',
    })
    expect(Task.Actions.Exec).toEqual({
      Command: COMMAND,
      Arguments: `"D:\\dự án <1>\\app's" --background-crawl`,
    })
    expect(existsSync(schtasks.file())).toBe(false)
  })

  it('tạo thất bại thì ném SchedulerError và vẫn xóa file tạm', async () => {
    const { schtasks, scheduler } = create(['/create'])
    await expect(scheduler.enable(60)).rejects.toThrow(SchedulerError)
    expect(existsSync(schtasks.file())).toBe(false)
  })

  it('xóa task', async () => {
    const { schtasks, scheduler } = create()
    await scheduler.disable()
    expect(schtasks.calls).toEqual([['/delete', '/tn', TASK_NAME, '/f']])
  })

  it('xóa thất bại trong khi task còn thì ném SchedulerError', async () => {
    await expect(create(['/delete']).scheduler.disable()).rejects.toThrow(SchedulerError)
  })

  it('xóa task không tồn tại không phải là lỗi', async () => {
    await expect(create(['/delete', '/query']).scheduler.disable()).resolves.toBeUndefined()
  })

  it('isEnabled theo việc truy vấn được task', async () => {
    await expect(create().scheduler.isEnabled()).resolves.toBe(true)
    await expect(create(['/query']).scheduler.isEnabled()).resolves.toBe(false)
  })
})
