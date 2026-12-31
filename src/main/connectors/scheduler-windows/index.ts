// Connector `windows-task`: một task trong Windows Task Scheduler (contracts/background-run.md).

import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SchedulerError } from '../../core/errors'
import type { SchedulerConnector } from '../../core/ports'
import { buildTaskXml } from './task-xml'

export const TASK_NAME = 'SignalDesk\\Background Crawl'

/** Ném lỗi khi `schtasks` thoát với mã khác 0. */
export type Schtasks = (args: readonly string[]) => Promise<void>

const runSchtasks: Schtasks = (args) =>
  new Promise((resolve, reject) => {
    // Đường dẫn tuyệt đối để một `schtasks.exe` khác trong PATH không chen vào.
    const file = join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'schtasks.exe')
    execFile(file, args, { windowsHide: true, timeout: 30_000 }, (error) =>
      error ? reject(error) : resolve(),
    )
  })

const failure = (cause: unknown) =>
  new SchedulerError(cause instanceof Error ? cause.message : String(cause), { cause })

export function createWindowsTaskScheduler({
  command,
  args,
  schtasks = runSchtasks,
}: {
  command: string
  args: readonly string[]
  schtasks?: Schtasks
}): SchedulerConnector {
  const isEnabled = () =>
    schtasks(['/query', '/tn', TASK_NAME]).then(
      () => true,
      () => false,
    )

  return {
    kind: 'scheduler',
    id: 'windows-task',
    async enable(intervalMinutes) {
      const directory = await mkdtemp(join(tmpdir(), 'signaldesk-task-'))
      try {
        const file = join(directory, 'task.xml')
        const startAt = new Date(Date.now() + intervalMinutes * 60_000)
        // schtasks đòi UTF-16 kèm BOM.
        const xml = buildTaskXml({ command, args, intervalMinutes, startAt })
        await writeFile(file, `\ufeff${xml}`, 'utf16le')
        await schtasks(['/create', '/xml', file, '/tn', TASK_NAME, '/f'])
      } catch (error) {
        throw failure(error)
      } finally {
        await rm(directory, { recursive: true, force: true }).catch(() => {})
      }
    },
    async disable() {
      try {
        await schtasks(['/delete', '/tn', TASK_NAME, '/f'])
      } catch (error) {
        // Xóa task không tồn tại cũng thoát với mã khác 0.
        if (await isEnabled()) throw failure(error)
      }
    },
    isEnabled,
  }
}
