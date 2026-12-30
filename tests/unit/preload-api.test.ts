import { describe, expect, it, vi } from 'vitest'
import { buildApi } from '../../src/preload/api'

type Listener = (event: unknown, data: unknown) => void

function fakeIpc() {
  const listeners = new Map<string, Set<Listener>>()
  return {
    invoke: vi.fn(async (_channel: string, ..._args: unknown[]) => ({ ok: true, data: null })),
    on(channel: string, listener: Listener) {
      listeners.set(channel, (listeners.get(channel) ?? new Set()).add(listener))
      return this
    },
    removeListener(channel: string, listener: Listener) {
      listeners.get(channel)?.delete(listener)
      return this
    },
    emit(channel: string, data: unknown) {
      for (const listener of listeners.get(channel) ?? []) listener({ sender: 'bí mật' }, data)
    },
  }
}

type Api = Record<string, Record<string, (...args: unknown[]) => unknown>>

describe('API của preload', () => {
  it('tạo một hàm cho mỗi channel, không có hàm gửi tới channel tùy ý', async () => {
    const ipc = fakeIpc()
    const api = buildApi(ipc, ['items.get', 'items.list'], []) as Api

    expect(Object.keys(api)).toEqual(['events', 'items'])
    expect(Object.keys(api['items']!)).toEqual(['get', 'list'])

    await api['items']!['get']!({ id: 1 }, 'thừa')
    expect(ipc.invoke).toHaveBeenLastCalledWith('items.get', { id: 1 })
    await api['items']!['list']!()
    expect(ipc.invoke).toHaveBeenLastCalledWith('items.list', undefined)
  })

  it('sự kiện chỉ chuyển dữ liệu và hủy đăng ký được', () => {
    const ipc = fakeIpc()
    const api = buildApi(ipc, [], ['onChanged']) as Api
    const callback = vi.fn()

    const unsubscribe = api['events']!['onChanged']!(callback) as () => void
    ipc.emit('event:onChanged', { ids: [1] })
    expect(callback.mock.calls).toEqual([[{ ids: [1] }]])

    unsubscribe()
    ipc.emit('event:onChanged', { ids: [2] })
    expect(callback).toHaveBeenCalledTimes(1)
  })
})
