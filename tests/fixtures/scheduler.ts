import { vi } from 'vitest'
import type { SchedulerConnector } from '../../src/main/core/ports'

export function fakeScheduler() {
  return {
    kind: 'scheduler',
    id: 'fake',
    enable: vi.fn(async (_intervalMinutes: number) => {}),
    disable: vi.fn(async () => {}),
    isEnabled: vi.fn(async () => true),
  } satisfies SchedulerConnector
}
