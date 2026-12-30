import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createLogger } from '../../src/main/logging'

const API_KEY = 'sk-ant-api03-AbCd_1234-efGH5678'

describe('logger', () => {
  let dir: string
  let file: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'signaldesk-log-'))
    file = join(dir, 'logs', 'main.log')
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  const lines = () => readFileSync(file, 'utf8').trimEnd().split('\n')

  it('ghi mỗi sự kiện một dòng JSON, tự tạo thư mục', () => {
    const logger = createLogger(file)
    logger.info('khởi động', { version: '0.1.0', count: 3 })
    logger.error('hỏng')

    const [first, second] = lines().map((line) => JSON.parse(line))
    expect(first).toMatchObject({
      level: 'info',
      message: 'khởi động',
      fields: { version: '0.1.0', count: 3 },
    })
    expect(Date.parse(first.time)).not.toBeNaN()
    expect(second).toMatchObject({ level: 'error', message: 'hỏng' })
  })

  it('che API key trong thông điệp, trường, lỗi và stack', () => {
    const logger = createLogger(file)
    const error = new Error(`401 cho key ${API_KEY}`)
    logger.warn(`key ${API_KEY} sai`, {
      detail: `x-api-key: ${API_KEY}`,
      header: 'Authorization: Bearer abc123def456ghi789',
      other: 'x-api-key="khong-theo-dinh-dang-anthropic"',
      error,
    })

    const text = readFileSync(file, 'utf8')
    expect(text).not.toContain('AbCd_1234')
    expect(text).not.toContain('abc123def456')
    expect(text).not.toContain('khong-theo-dinh-dang')
    expect(text).toContain('[đã che]')
  })

  it('không ghi output thô của tiến trình con', () => {
    const logger = createLogger(file)
    const error = Object.assign(new Error('claude thoát với mã 1'), {
      stdout: '{"email":"ai-do@example.com"}',
      stderr: 'bi-mat-stderr',
    })
    logger.error('claude lỗi', {
      stdout: 'bi-mat-stdout',
      stderr: 'bi-mat-stderr',
      output: 'bi-mat-output',
      error,
    })

    const text = readFileSync(file, 'utf8')
    expect(text).not.toContain('bi-mat')
    expect(text).not.toContain('ai-do@example.com')
    expect(text).toContain('claude thoát với mã 1')
  })

  it('không cho nội dung bên ngoài chen thêm dòng log', () => {
    createLogger(file).info('tiêu đề feed: a\n{"level":"error"}')
    expect(lines()).toHaveLength(1)
  })

  it('cắt giá trị quá dài', () => {
    createLogger(file).info('dài', { body: 'x'.repeat(100_000) })
    expect(readFileSync(file, 'utf8').length).toBeLessThan(5_000)
  })

  it('không ném lỗi khi không ghi được file', () => {
    const blocker = join(dir, 'blocker')
    writeFileSync(blocker, '')
    expect(() => createLogger(join(blocker, 'main.log')).error('x')).not.toThrow()
  })
})
