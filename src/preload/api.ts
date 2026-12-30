// Tạo đối tượng expose cho Renderer: mỗi channel một hàm riêng, không có hàm gửi tới channel tùy ý.

import { eventChannel } from '../shared/ipc'

/** Phần của `ipcRenderer` mà preload dùng. */
export interface RendererIpc {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>
  on(channel: string, listener: (event: unknown, data: unknown) => void): unknown
  removeListener(channel: string, listener: (event: unknown, data: unknown) => void): unknown
}

export function buildApi(
  ipc: RendererIpc,
  channelNames: readonly string[],
  eventNames: readonly string[],
): object {
  const events = Object.fromEntries(
    eventNames.map((name) => [
      name,
      (callback: (data: unknown) => void) => {
        // Không chuyển đối tượng event của Electron sang Renderer.
        const listener = (_event: unknown, data: unknown) => callback(data)
        ipc.on(eventChannel(name), listener)
        return () => void ipc.removeListener(eventChannel(name), listener)
      },
    ]),
  )

  const api: Record<string, Record<string, unknown>> = { events }
  for (const channel of channelNames) {
    const [group, method] = channel.split('.') as [string, string]
    api[group] ??= {}
    api[group][method] = (input?: unknown) => ipc.invoke(channel, input)
  }
  return api
}
