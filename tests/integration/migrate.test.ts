import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate, type Migration } from '../../src/main/db/migrate'

const createA: Migration = { version: 1, up: (db) => db.exec('CREATE TABLE a (id INTEGER)') }
const createB: Migration = { version: 2, up: (db) => db.exec('CREATE TABLE b (id INTEGER)') }

describe('database', () => {
  let dir: string
  let file: string
  const opened: DatabaseSync[] = []

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'signaldesk-db-'))
    file = join(dir, 'nested', 'app.db')
  })
  afterEach(() => {
    for (const db of opened.splice(0)) db.close()
    rmSync(dir, { recursive: true, force: true })
  })

  function open(): DatabaseSync {
    const db = openDatabase(file)
    opened.push(db)
    return db
  }
  const pragma = (db: DatabaseSync, name: string) =>
    Object.values(db.prepare(`PRAGMA ${name}`).get() ?? {})[0]
  const tables = (db: DatabaseSync) =>
    db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all()
      .map((row) => row['name'])

  it('mở với WAL, busy timeout và khóa ngoại', () => {
    const db = open()
    expect(pragma(db, 'journal_mode')).toBe('wal')
    expect(pragma(db, 'busy_timeout')).toBe(5000)
    expect(pragma(db, 'foreign_keys')).toBe(1)
  })

  it('chạy mọi migration theo thứ tự và ghi user_version', () => {
    const db = open()
    migrate(db, [createA, createB])
    expect(tables(db)).toEqual(['a', 'b'])
    expect(pragma(db, 'user_version')).toBe(2)
  })

  it('chỉ chạy migration còn thiếu, kể cả sau khi mở lại', () => {
    const first = open()
    migrate(first, [createA])
    first.prepare('INSERT INTO a VALUES (7)').run()

    const second = open()
    migrate(second, [createA, createB])
    migrate(second, [createA, createB])

    expect(tables(second)).toEqual(['a', 'b'])
    expect(second.prepare('SELECT id FROM a').all()).toHaveLength(1)
  })

  it('migration lỗi được hoàn tác cả bảng lẫn phiên bản', () => {
    const db = open()
    const broken: Migration = {
      version: 2,
      up: (target) => {
        target.exec('CREATE TABLE b (id INTEGER)')
        target.exec('khong phai SQL')
      },
    }
    expect(() => migrate(db, [createA, broken])).toThrow()
    expect(tables(db)).toEqual(['a'])
    expect(pragma(db, 'user_version')).toBe(1)
    expect(db.isTransaction).toBe(false)
  })

  it('từ chối database của phiên bản mới hơn', () => {
    const db = open()
    db.exec('PRAGMA user_version = 3')
    expect(() => migrate(db, [createA, createB])).toThrow(/mới hơn/)
    expect(tables(db)).toEqual([])
  })

  it('từ chối danh sách migration không liên tục trước khi đổi gì', () => {
    const db = open()
    expect(() => migrate(db, [createB])).toThrow()
    expect(tables(db)).toEqual([])
  })
})
