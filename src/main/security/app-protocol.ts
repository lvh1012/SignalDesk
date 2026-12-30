// Phục vụ giao diện qua `app://` thay cho `file://`, kèm CSP (research.md R9).

import { readFile } from 'node:fs/promises'
import { extname, isAbsolute, relative, resolve } from 'node:path'
import { protocol } from 'electron'

const SCHEME = 'app'
const HOST = 'bundle'

export const APP_ORIGIN = `${SCHEME}://${HOST}`
export const APP_URL = `${APP_ORIGIN}/index.html`

// `default-src` không bao gồm `base-uri`, `form-action` và `frame-ancestors`.
const CONTENT_SECURITY_POLICY =
  "default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
}

/** Phải gọi trước khi `app` sẵn sàng. */
export function registerAppScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
  ])
}

/** Đường dẫn file ứng với URL, hoặc null nếu URL không trỏ vào trong `rootDir`. */
export function resolveAppPath(rootDir: string, requestUrl: string): string | null {
  const url = URL.parse(requestUrl)
  if (url?.protocol !== `${SCHEME}:` || url.host !== HOST) return null

  let pathname: string
  try {
    pathname = decodeURIComponent(url.pathname)
  } catch {
    return null
  }
  if (pathname.includes('\0')) return null

  const file = resolve(rootDir, `.${pathname}`)
  const inside = relative(rootDir, file)
  if (!inside || inside.startsWith('..') || isAbsolute(inside)) return null
  return file
}

export function createAppHandler(rootDir: string) {
  return async ({ url }: { url: string }): Promise<Response> => {
    const notFound = new Response(null, { status: 404 })
    const file = resolveAppPath(rootDir, url)
    if (!file) return notFound
    try {
      return new Response(await readFile(file), {
        headers: {
          'content-type': CONTENT_TYPES[extname(file)] ?? 'application/octet-stream',
          'content-security-policy': CONTENT_SECURITY_POLICY,
          'x-content-type-options': 'nosniff',
        },
      })
    } catch {
      return notFound
    }
  }
}

/** Chỉ session mặc định có giao thức này; cửa sổ trang ngoài dùng partition riêng nên không truy cập được. */
export function serveApp(rootDir: string): void {
  protocol.handle(SCHEME, createAppHandler(rootDir))
}
