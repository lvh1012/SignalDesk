// Lắp ráp phần lõi của US2 trên một database thật với LLM giả, cho integration và contract test.

import { vi } from 'vitest'
import { createSummaryQueue } from '../../src/main/core/summarize/queue'
import type { LlmConnector, LlmRequest, LlmResponse } from '../../src/main/core/ports'
import { createBriefsRepo } from '../../src/main/db/briefs-repo'
import { createSettingsRepo } from '../../src/main/db/settings-repo'
import { createCore } from './core'
import { BRIEF_OUTPUT } from './sse'

export const LONG_CONTENT = 'Nội dung đủ dài để tóm tắt. '.repeat(20)

export const reply = (): LlmResponse => ({ output: BRIEF_OUTPUT, model: 'claude-haiku-5-5' })

export function fakeLlm(
  overrides: Partial<Pick<LlmConnector, 'id' | 'usesApiKey' | 'concurrency'>> = {},
) {
  return {
    kind: 'llm',
    id: 'fake',
    displayName: 'LLM giả',
    usesApiKey: false,
    concurrency: 1,
    checkReady: vi.fn(async () => {}),
    generate: vi.fn(async (_request: LlmRequest, _signal: AbortSignal) => reply()),
    ...overrides,
  } satisfies LlmConnector
}

export function createSummaryCore(file: string, llm: LlmConnector | null = fakeLlm()) {
  const core = createCore(file)
  const briefs = createBriefsRepo(core.db)
  const settings = createSettingsRepo(core.db)
  const content = { fetch: vi.fn(async () => false), verify: vi.fn(async () => {}) }
  const onProgress = vi.fn()
  const onStopped = vi.fn()
  const active = { llm }
  const queue = createSummaryQueue({
    articles: core.articles,
    briefs,
    settings,
    runs: core.runs,
    content,
    llm: () => active.llm,
    logger: core.logger,
    onProgress,
    onStopped,
    onArticlesChanged: core.onArticlesChanged,
  })

  const sourceId =
    core.sourcesRepo.list()[0]?.id ?? core.sourcesRepo.insert('Nguồn', 'https://example.com/feed')

  /** Thêm bài; bài thêm sau mới hơn. */
  function addArticles(count: number, content = LONG_CONTENT): number[] {
    const start = core.articles.list({ limit: 100 }).items.length
    const items = Array.from({ length: count }, (_, index) => {
      const n = start + index + 1
      return {
        guid: `${n}`,
        url: `https://example.com/${n}`,
        canonicalUrl: `https://example.com/${n}`,
        title: `Bài ${n}`,
        publishedAt: Date.UTC(2026, 11, 1, 0, n),
        content,
      }
    })
    return core.articles.insertNew(sourceId, items, Date.now()).ids
  }

  const statuses = (ids: number[]) => ids.map((id) => core.articles.get(id)!.status)

  return { ...core, briefs, settings, content, queue, active, onProgress, onStopped, addArticles, statuses }
}
