import { describe, expect, it } from 'vitest'
import type { LlmConnector, SourceConnector } from '../../src/main/core/ports'
import { ConnectorRegistry } from '../../src/main/core/registry'
import { registerConnectors } from '../../src/main/connectors/register'

const source = (id: string): SourceConnector => ({
  kind: 'source',
  id,
  probe: async () => ({ title: id }),
  fetchItems: async () => ({ items: [], warnings: [] }),
})

const llm = (id: string): LlmConnector => ({
  kind: 'llm',
  id,
  displayName: id,
  usesApiKey: true,
  concurrency: 1,
  checkReady: async () => {},
  generate: async () => ({ output: null, model: id }),
})

describe('ConnectorRegistry', () => {
  it('trả connector theo loại và id', () => {
    const registry = new ConnectorRegistry()
    const rss = source('rss')
    registry.register(rss)

    expect(registry.get('source', 'rss')).toBe(rss)
    expect(registry.get('source', 'khong-co')).toBeUndefined()
    expect(registry.get('llm', 'rss')).toBeUndefined()
  })

  it('liệt kê theo loại, giữ thứ tự đăng ký', () => {
    const registry = new ConnectorRegistry()
    registry.register(llm('b'))
    registry.register(source('rss'))
    registry.register(llm('a'))

    expect(registry.list('llm').map((item) => item.id)).toEqual(['b', 'a'])
    expect(registry.list('scheduler')).toEqual([])
  })

  it('từ chối đăng ký trùng id trong cùng loại', () => {
    const registry = new ConnectorRegistry()
    registry.register(source('rss'))
    expect(() => registry.register(source('rss'))).toThrow(/source:rss/)
    expect(() => registry.register(llm('rss'))).not.toThrow()
  })

  it('điểm lắp ráp đăng ký connector của US1 đến US5, lịch chỉ có trên Windows', () => {
    const registry = new ConnectorRegistry()
    registerConnectors(registry, {
      fetch: async () => new Response(),
      articleSession: { fetch: async () => new Response(), allowPrivateHost: () => () => {} },
      getApiKey: async () => null,
      backgroundCommand: { command: 'SignalDesk.exe', args: ['--background-crawl'] },
    })
    expect(registry.list('scheduler').map((item) => item.id)).toEqual(
      process.platform === 'win32' ? ['windows-task'] : [],
    )
    expect(registry.list('source').map((item) => item.id)).toEqual(['rss'])
    expect(registry.list('content').map((item) => item.id)).toEqual(['http', 'browser'])
    expect(registry.list('llm').map((item) => item.id)).toEqual(['anthropic-api', 'claude-code'])
  })
})
