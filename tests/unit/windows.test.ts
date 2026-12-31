import { describe, expect, it, vi } from 'vitest'
import { createExternalWindow, createUiWindow } from '../../src/main/security/windows'
import { isWebUrl } from '../../src/shared/url'

vi.mock('electron', () => {
  class FakeContents {
    url = ''
    openHandler: ((details: { url: string }) => { action: string }) | undefined
    private readonly listeners = new Map<string, ((event: unknown) => void)[]>()
    on(name: string, listener: (event: unknown) => void) {
      this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener])
    }
    emit(name: string, event: unknown) {
      for (const listener of this.listeners.get(name) ?? []) listener(event)
    }
    setWindowOpenHandler(handler: FakeContents['openHandler']) {
      this.openHandler = handler
    }
    getURL() {
      return this.url
    }
  }
  class BrowserWindow {
    readonly webContents = new FakeContents()
    constructor(readonly options: { show?: boolean; webPreferences: Record<string, unknown> }) {}
  }
  return { BrowserWindow }
})

interface FakeWindow {
  options: { show?: boolean; webPreferences: Record<string, unknown> }
  webContents: {
    url: string
    openHandler: (details: { url: string }) => { action: string }
    emit(name: string, event: unknown): void
  }
}

const NAVIGATION_EVENTS = ['will-navigate', 'will-redirect', 'will-frame-navigate']

const ui = () => createUiWindow({ preloadPath: '/x/preload.cjs' }) as unknown as FakeWindow
const external = () =>
  createExternalWindow({ partition: 'persist:articles', show: false }) as unknown as FakeWindow

function blocked(window: FakeWindow, name: string, url: string, isMainFrame = true): boolean {
  const preventDefault = vi.fn()
  window.webContents.emit(name, { url, isMainFrame, preventDefault })
  return preventDefault.mock.calls.length > 0
}

describe('factory cửa sổ', () => {
  it.each([
    ['giao diện', ui],
    ['trang ngoài', external],
  ])('cửa sổ %s đặt cứng cấu hình bảo mật và chặn cửa sổ mới', (_name, create) => {
    const window = create()
    expect(window.options.webPreferences).toMatchObject({
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      sandbox: true,
      webSecurity: true,
      webviewTag: false,
    })
    expect(window.webContents.openHandler({ url: 'https://example.com' })).toEqual({
      action: 'deny',
    })
    expect(blocked(window, 'will-attach-webview', '')).toBe(true)
  })

  it('cửa sổ giao diện có preload và chặn mọi điều hướng', () => {
    const window = ui()
    window.webContents.url = 'app://bundle/index.html'
    expect(window.options.webPreferences['preload']).toBe('/x/preload.cjs')
    for (const name of NAVIGATION_EVENTS) {
      expect(blocked(window, name, 'https://example.com/')).toBe(true)
      expect(blocked(window, name, 'app://bundle/khac.html')).toBe(true)
      expect(blocked(window, name, 'app://bundle/index.html', false)).toBe(true)
    }
    // Tải lại đúng trang đang mở (HMR khi phát triển) vẫn được.
    expect(blocked(window, 'will-navigate', 'app://bundle/index.html')).toBe(false)
  })

  it('cửa sổ trang ngoài không có preload, dùng partition riêng', () => {
    const window = external()
    expect(window.options.webPreferences['preload']).toBeUndefined()
    expect(window.options.webPreferences['partition']).toBe('persist:articles')
    expect(window.options.show).toBe(false)
  })

  it('cửa sổ trang ngoài chỉ cho điều hướng http, https', () => {
    const window = external()
    for (const name of NAVIGATION_EVENTS) {
      expect(blocked(window, name, 'https://example.com/')).toBe(false)
      expect(blocked(window, name, 'http://example.com/')).toBe(false)
      for (const url of [
        'file:///etc/passwd',
        'app://bundle/index.html',
        'javascript:alert(1)',
        'ms-settings:display',
        'data:text/html,x',
      ]) {
        expect(blocked(window, name, url), `${name} ${url}`).toBe(true)
      }
    }
  })

  it('khung con của trang ngoài được dùng tài liệu trong trang', () => {
    const window = external()
    expect(blocked(window, 'will-frame-navigate', 'about:blank', false)).toBe(false)
    expect(blocked(window, 'will-frame-navigate', 'data:text/html,x', false)).toBe(false)
    expect(blocked(window, 'will-frame-navigate', 'file:///etc/passwd', false)).toBe(true)
  })

  it('nhận diện URL web', () => {
    expect(isWebUrl('https://example.com')).toBe(true)
    expect(isWebUrl('HTTP://example.com')).toBe(true)
    expect(isWebUrl('file:///x')).toBe(false)
    expect(isWebUrl('khong phai url')).toBe(false)
  })
})
