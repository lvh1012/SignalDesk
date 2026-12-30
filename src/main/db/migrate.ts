// Chạy migration đánh số theo `PRAGMA user_version` (research.md R3).

import type { DatabaseSync } from 'node:sqlite'

export interface Migration {
  /** Bắt đầu từ 1 và liên tục. */
  readonly version: number
  up(db: DatabaseSync): void
}

export function migrate(db: DatabaseSync, migrations: readonly Migration[]): void {
  migrations.forEach((migration, index) => {
    if (migration.version !== index + 1) {
      throw new Error(`Migration ở vị trí ${index} phải có version ${index + 1}`)
    }
  })

  const current = Number(db.prepare('PRAGMA user_version').get()?.['user_version'])
  if (current > migrations.length) {
    throw new Error('Database được tạo bởi phiên bản mới hơn của ứng dụng')
  }

  for (const migration of migrations.slice(current)) {
    db.exec('BEGIN IMMEDIATE')
    try {
      migration.up(db)
      db.exec(`PRAGMA user_version = ${migration.version}`)
      db.exec('COMMIT')
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK')
      throw error
    }
  }
}
