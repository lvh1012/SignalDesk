// Bảng `host_states`: host đang từ chối yêu cầu (FR-015).

import type { DatabaseSync } from 'node:sqlite'

export interface HostState {
  consecutiveBlocks: number
  pausedUntil: number | null
}

export function createHostStatesRepo(db: DatabaseSync) {
  return {
    get(host: string): HostState {
      const row = db
        .prepare('SELECT consecutive_blocks, paused_until FROM host_states WHERE host = ?')
        .get(host)
      return {
        consecutiveBlocks: Number(row?.['consecutive_blocks'] ?? 0),
        pausedUntil: row?.['paused_until'] == null ? null : Number(row['paused_until']),
      }
    },
    save(host: string, { consecutiveBlocks, pausedUntil }: HostState): void {
      db.prepare(
        'INSERT OR REPLACE INTO host_states (host, consecutive_blocks, paused_until) VALUES (?, ?, ?)',
      ).run(host, consecutiveBlocks, pausedUntil)
    },
    reset(host: string): void {
      db.prepare('DELETE FROM host_states WHERE host = ?').run(host)
    },
  }
}
export type HostStatesRepo = ReturnType<typeof createHostStatesRepo>
