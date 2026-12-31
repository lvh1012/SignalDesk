// Handler của US2: tóm tắt, cài đặt và cấu hình LLM (contracts/ipc.md).

import type { us2Channels } from '../../shared/ipc'
import type { SettingsView } from '../../shared/settings'
import type { ContentService } from '../core/content/content-service'
import { AppError } from '../core/errors'
import type { ConnectorRegistry } from '../core/registry'
import type { ScheduleService } from '../core/settings/schedule-service'
import type { SummaryQueue } from '../core/summarize/queue'
import type { ArticlesRepo } from '../db/articles-repo'
import type { SettingsRepo } from '../db/settings-repo'
import type { Logger } from '../logging'
import { API_KEY, type SecretStore } from '../security/secret-store'
import type { Handlers } from './router'

export interface Us2Dependencies {
  articles: ArticlesRepo
  queue: SummaryQueue
  settings: SettingsRepo
  schedule: Pick<ScheduleService, 'available' | 'update'>
  secrets: SecretStore
  registry: ConnectorRegistry
  content: Pick<ContentService, 'verify'>
  logger: Logger
}

export function createUs2Handlers({
  articles,
  queue,
  settings,
  schedule,
  secrets,
  registry,
  content,
  logger,
}: Us2Dependencies): Handlers<typeof us2Channels> {
  async function view(): Promise<SettingsView> {
    return {
      ...settings.get(),
      hasApiKey: secrets.has(API_KEY),
      apiKeyHint: await secrets.hint(API_KEY),
      scheduleAvailable: schedule.available,
    }
  }

  function findMethod(id: string) {
    const llm = registry.get('llm', id)
    if (!llm) throw new AppError('INVALID_INPUT', 'Phương thức LLM không tồn tại.')
    return llm
  }

  function findArticle(id: number) {
    const article = articles.getForSummary(id)
    if (!article) throw new AppError('NOT_FOUND', 'Không tìm thấy bài viết.')
    return article
  }

  return {
    'summaries.status': () => queue.status(),
    'summaries.run': ({ articleId }) => {
      queue.run(articleId)
      return null
    },
    'summaries.countPending': () => ({ count: queue.countPending() }),
    'summaries.runAllPending': ({ confirmedCount }) => ({
      queued: queue.runAllPending(confirmedCount),
    }),
    'summaries.cancel': () => {
      queue.cancel()
      return null
    },
    'settings.get': view,
    'settings.update': async (patch) => {
      if (patch['llm.method']) findMethod(patch['llm.method'])
      // Router không ghi log lỗi đã biết, nên ghi ở đây để còn biết vì sao `schtasks` từ chối.
      await schedule.update(patch).catch((error: unknown) => {
        logger.error('Không lưu được cài đặt', {
          error: error instanceof Error ? error : String(error),
        })
        throw error
      })
      return view()
    },
    'llm.setApiKey': async ({ apiKey }) => {
      await secrets.set(API_KEY, apiKey)
      if (!settings.get()['llm.method']) {
        const llm = registry.list('llm').find((candidate) => candidate.usesApiKey)
        if (llm) settings.update({ 'llm.method': llm.id })
      }
      return { hint: apiKey.slice(-4) }
    },
    'llm.clearApiKey': () => {
      secrets.delete(API_KEY)
      const method = settings.get()['llm.method']
      if (method && registry.get('llm', method)?.usesApiKey) {
        settings.update({ 'llm.method': null })
      }
      return null
    },
    'llm.listMethods': () =>
      registry.list('llm').map(({ id, displayName, usesApiKey }) => ({
        id,
        displayName,
        usesApiKey,
      })),
    'llm.testConnection': async ({ method }) => {
      const llm = findMethod(method)
      if (llm.usesApiKey && !secrets.has(API_KEY)) {
        throw new AppError('LLM_NOT_CONFIGURED', 'Chưa có API key.')
      }
      await llm.checkReady(settings.get()['llm.model'], AbortSignal.timeout(30_000))
      return { ready: true }
    },
    'articles.refetch': ({ id }) => {
      queue.refetch(id)
      return null
    },
    'articles.verifyInApp': ({ id }) => {
      const article = findArticle(id)
      // Không chờ: người dùng có thể để cửa sổ mở rất lâu.
      void content
        .verify(article)
        .then(() => queue.refetch(id))
        .catch((error: unknown) => {
          logger.error('Không xác minh được trang', {
            articleId: id,
            error: error instanceof Error ? error : String(error),
          })
        })
      return null
    },
  }
}
