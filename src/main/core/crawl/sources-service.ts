// Quản lý nguồn: kiểm tra feed trước khi lưu và từ chối địa chỉ trùng (FR-001 đến FR-003).

import type { Source, SourceCreate, SourceUpdate } from '../../../shared/source'
import type { SourcesRepo } from '../../db/sources-repo'
import { AppError } from '../errors'
import type { SourceConnector } from '../ports'
import { canonicalizeUrl } from './canonical-url'

function normalize(feedUrl: string): string {
  const url = canonicalizeUrl(feedUrl)
  if (!url) throw new AppError('INVALID_INPUT', 'Địa chỉ phải là http hoặc https.')
  return url
}

export function createSourcesService(repo: SourcesRepo, connector: SourceConnector) {
  function find(id: number): Source {
    const source = repo.get(id)
    if (!source) throw new AppError('NOT_FOUND', 'Không tìm thấy nguồn.')
    return source
  }

  /** Trả về nguồn đã xóa đang giữ địa chỉ này, nếu có. */
  function assertFree(feedUrl: string, ownId?: number) {
    const existing = repo.findByFeedUrl(feedUrl)
    if (!existing || existing.id === ownId) return undefined
    if (!existing.deleted) {
      throw new AppError('DUPLICATE_SOURCE', `Địa chỉ này đã có trong danh sách: ${existing.name}.`)
    }
    return existing
  }

  const probe = (url: string) => connector.probe(url, new AbortController().signal)

  return {
    list: () => repo.list(),

    async create({ feedUrl, name }: SourceCreate): Promise<Source> {
      const url = normalize(feedUrl)
      assertFree(url)
      const { title } = await probe(url)
      // Kiểm tra lại: trong lúc đọc feed, một yêu cầu khác có thể đã thêm cùng địa chỉ.
      const deleted = assertFree(url)
      const finalName = name ?? (title.slice(0, 200) || new URL(url).host)
      if (!deleted) return find(repo.insert(finalName, url))
      repo.restore(deleted.id, finalName)
      return find(deleted.id)
    },

    async update({ id, name, feedUrl }: SourceUpdate): Promise<Source> {
      const url = feedUrl === undefined ? find(id).feedUrl : normalize(feedUrl)
      const assertAvailable = () => {
        // Nguồn đã xóa vẫn giữ địa chỉ của nó, để thêm lại thì khôi phục đúng bài cũ.
        const deleted = assertFree(url, id)
        if (deleted) {
          throw new AppError(
            'DUPLICATE_SOURCE',
            `Địa chỉ này thuộc nguồn đã xóa “${deleted.name}”. Hãy thêm lại nguồn đó.`,
          )
        }
      }
      if (url !== find(id).feedUrl) {
        assertAvailable()
        await probe(url)
        assertAvailable()
      }
      repo.update(id, name ?? find(id).name, url)
      return find(id)
    },

    setEnabled({ id, enabled }: { id: number; enabled: boolean }): Source {
      find(id)
      repo.setEnabled(id, enabled)
      return find(id)
    },

    remove(id: number): void {
      find(id)
      repo.remove(id, Date.now())
    },
  }
}
export type SourcesService = ReturnType<typeof createSourcesService>
