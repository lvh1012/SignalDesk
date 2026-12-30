import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createAppHandler, resolveAppPath } from '../../src/main/security/app-protocol'

vi.mock('electron', () => ({ protocol: {} }))

describe('giao thức app://', () => {
  let dir: string
  let root: string

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'signaldesk-app-'))
    root = join(dir, 'renderer')
    mkdirSync(join(root, 'assets'), { recursive: true })
    writeFileSync(join(root, 'index.html'), '<!doctype html>')
    writeFileSync(join(root, 'assets', 'index.js'), 'export {}')
    writeFileSync(join(dir, 'secret.txt'), 'bí mật')
  })
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  const get = (url: string) => createAppHandler(root)({ url })

  it('phục vụ file kèm CSP và đúng content-type', async () => {
    const page = await get('app://bundle/index.html')
    expect(page.status).toBe(200)
    expect(page.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(page.headers.get('content-security-policy')).toContain("default-src 'self'")
    expect(page.headers.get('x-content-type-options')).toBe('nosniff')
    await expect(page.text()).resolves.toBe('<!doctype html>')

    const script = await get('app://bundle/assets/index.js')
    expect(script.headers.get('content-type')).toBe('text/javascript; charset=utf-8')
  })

  it.each([
    'app://bundle/../secret.txt',
    'app://bundle/%2e%2e/secret.txt',
    'app://bundle/..%2fsecret.txt',
    'app://bundle/assets/..%2f..%2fsecret.txt',
    'app://bundle/khong-co.js',
    'app://bundle/assets',
    'app://bundle/',
    'app://khac/index.html',
    'app://bundle/%00',
    'app://bundle/%zz',
  ])('trả 404 cho %s', async (url) => {
    const response = await get(url)
    expect(response.status).toBe(404)
    await expect(response.text()).resolves.toBe('')
  })

  it('không bao giờ trỏ ra ngoài thư mục gốc', () => {
    expect(resolveAppPath(root, 'app://bundle/..%2fsecret.txt')).toBeNull()
    expect(resolveAppPath(root, 'file:///etc/passwd')).toBeNull()
    expect(resolveAppPath(root, 'app://bundle/assets/index.js')).toBe(
      join(root, 'assets', 'index.js'),
    )
  })
})
