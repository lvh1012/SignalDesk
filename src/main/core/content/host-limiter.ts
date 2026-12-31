// Giãn cách yêu cầu tới cùng một host và tạm ngừng host đang từ chối (FR-015, research.md R6).

import { setTimeout as sleep } from 'node:timers/promises'
import type { HostStatesRepo } from '../../db/host-states-repo'

const BLOCK_LIMIT = 3
const PAUSE_MS = 6 * 60 * 60 * 1000

export function createHostLimiter(repo: HostStatesRepo, { gapMs = 2000 } = {}) {
  const tails = new Map<string, Promise<unknown>>()
  const lastEnd = new Map<string, number>()

  return {
    /** Mỗi host một yêu cầu tại một thời điểm, cách yêu cầu trước ít nhất `gapMs`. */
    run<T>(host: string, task: () => Promise<T>): Promise<T> {
      const result = (tails.get(host) ?? Promise.resolve()).then(async () => {
        const wait = (lastEnd.get(host) ?? 0) + gapMs - Date.now()
        if (wait > 0) await sleep(wait)
        try {
          return await task()
        } finally {
          lastEnd.set(host, Date.now())
        }
      })
      tails.set(
        host,
        result.catch(() => {}),
      )
      return result
    },
    isPaused: (host: string) => (repo.get(host).pausedUntil ?? 0) > Date.now(),
    recordBlock(host: string): void {
      const count = repo.get(host).consecutiveBlocks + 1
      // Đếm lại từ đầu khi ngừng, để hết hạn thì host được thử đủ số lần.
      const pause = count >= BLOCK_LIMIT
      repo.save(host, {
        consecutiveBlocks: pause ? 0 : count,
        pausedUntil: pause ? Date.now() + PAUSE_MS : null,
      })
    },
    recordSuccess: (host: string) => repo.reset(host),
  }
}
export type HostLimiter = ReturnType<typeof createHostLimiter>
