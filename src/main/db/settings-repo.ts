// Bảng `settings`. Giá trị được validate khi đọc và ghi; giá trị hỏng quay về mặc định.

import type { DatabaseSync } from 'node:sqlite'
import { DEFAULT_SETTINGS, settingsShape, type Settings } from '../../shared/settings'
import { DEFAULT_TEMPLATE, templateSchema, type Template } from '../../shared/template'

export function createSettingsRepo(db: DatabaseSync) {
  function read(key: string): unknown {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key)
    if (!row) return undefined
    try {
      return JSON.parse(String(row['value'])) as unknown
    } catch {
      return undefined
    }
  }

  function get(): Settings {
    const entries = Object.entries(settingsShape).map(([key, schema]) => {
      const parsed = schema.safeParse(read(key))
      return [key, parsed.success ? parsed.data : DEFAULT_SETTINGS[key as keyof Settings]]
    })
    return Object.fromEntries(entries) as Settings
  }

  return {
    get,
    update(patch: Partial<Settings>): Settings {
      const write = db.prepare(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
      )
      db.exec('BEGIN IMMEDIATE')
      try {
        for (const [key, value] of Object.entries(patch)) {
          if (value === undefined) continue
          const schema = settingsShape[key as keyof Settings]
          write.run(key, JSON.stringify(schema.parse(value)))
        }
        db.exec('COMMIT')
      } catch (error) {
        if (db.isTransaction) db.exec('ROLLBACK')
        throw error
      }
      return get()
    },
    /** US4 thêm lưu và khôi phục. */
    getTemplate(): Template {
      const parsed = templateSchema.safeParse(read('template'))
      return parsed.success ? parsed.data : DEFAULT_TEMPLATE
    },
  }
}
export type SettingsRepo = ReturnType<typeof createSettingsRepo>
