// Quickstart kịch bản 5, phần không cần Task Scheduler: `--background-crawl` crawl rồi tự thoát.
// Lịch được bật thẳng trong database và không mở giao diện, nên máy chạy test không bị tạo task.

import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { openDatabase } from '../../src/main/db/connection'
import { createCrawlRunsRepo } from '../../src/main/db/crawl-runs-repo'
import { migrate } from '../../src/main/db/migrate'
import { migrations } from '../../src/main/db/migrations'
import { createSettingsRepo } from '../../src/main/db/settings-repo'
import { createSourcesRepo } from '../../src/main/db/sources-repo'
import { rssFeed, startFixtureServer, type FixtureServer } from '../fixtures/server'

const root = resolve(import.meta.dirname, '../..')
/** Ngoài Electron, gói `electron` trả đường dẫn tới file chạy. */
const electron = createRequire(import.meta.url)('electron') as string

let server: FixtureServer
let userData: string

test.beforeEach(async () => {
  server = await startFixtureServer()
  userData = mkdtempSync(join(tmpdir(), 'signaldesk-e2e-'))
})

test.afterEach(async () => {
  await server.close()
  rmSync(userData, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
})

test('chạy nền crawl theo lịch rồi tự thoát với mã 0', async () => {
  const entries = [1, 2].map((n) => ({
    title: `Bài ${n}`,
    link: server.url(`/${n}`),
    guid: `${n}`,
    publishedAt: new Date(),
  }))
  server.route('/feed', rssFeed(entries))
  const open = () => {
    const db = openDatabase(join(userData, 'signaldesk.db'))
    migrate(db, migrations)
    return db
  }
  const seeded = open()
  createSourcesRepo(seeded).insert('Nguồn', server.url('/feed'))
  createSettingsRepo(seeded).update({ 'schedule.enabled': true })
  seeded.close()

  const env = { ...process.env }
  delete env['ELECTRON_RENDERER_URL']
  const app = spawn(electron, ['.', '--background-crawl', `--user-data-dir=${userData}`], {
    cwd: root,
    env,
    stdio: 'ignore',
  })
  try {
    const exitCode = await new Promise<number | null>((done, reject) => {
      app.once('error', reject)
      app.once('exit', done)
    })
    expect(exitCode).toBe(0)
  } finally {
    app.kill()
  }

  const db = open()
  expect(createCrawlRunsRepo(db).recent(5)).toMatchObject([
    // Chưa cấu hình LLM nên bài mới không được tóm tắt, và không có hộp thoại nào.
    { trigger: 'scheduled', state: 'completed', newCount: 2, summaryStopReason: 'not_configured' },
  ])
  db.close()
})
