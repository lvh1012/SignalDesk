// Điểm lắp ráp: nơi duy nhất được import connector cụ thể (constitution III).

import type { ConnectorRegistry } from '../core/registry'
import type { ArticleSession } from '../security/article-session'
import { createBrowserContent } from './content-browser'
import { createHttpContent } from './content-http'
import { createAnthropicApiLlm } from './llm-anthropic-api'
import { createClaudeCodeLlm } from './llm-claude-code'
import { createWindowsTaskScheduler } from './scheduler-windows'
import { createRssSource, type Fetch } from './source-rss'

export interface ConnectorDependencies {
  fetch: Fetch
  articleSession: ArticleSession
  getApiKey(): Promise<string | null>
  /** Lệnh mà lịch chạy nền phải gọi. */
  backgroundCommand: { command: string; args: readonly string[] }
  /** Chỉ để test e2e trỏ tới server giả. */
  anthropicBaseUrl?: string | undefined
}

export function registerConnectors(
  registry: ConnectorRegistry,
  {
    fetch,
    articleSession,
    getApiKey,
    backgroundCommand,
    anthropicBaseUrl,
  }: ConnectorDependencies,
): void {
  registry.register(createRssSource(fetch))
  registry.register(createHttpContent(articleSession))
  registry.register(createBrowserContent(articleSession))
  registry.register(
    createAnthropicApiLlm({
      getApiKey,
      baseURL: anthropicBaseUrl,
      // `net.fetch` dùng proxy hệ thống; SDK luôn gọi bằng chuỗi hoặc URL.
      fetch: (input, init) => fetch(String(input), init),
    }),
  )
  registry.register(createClaudeCodeLlm())
  if (process.platform === 'win32') {
    registry.register(createWindowsTaskScheduler(backgroundCommand))
  }
}
