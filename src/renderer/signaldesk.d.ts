import type { SignalDeskApi } from '../shared/ipc'

declare global {
  interface Window {
    /** Do preload expose. */
    readonly signaldesk: SignalDeskApi
  }
}
