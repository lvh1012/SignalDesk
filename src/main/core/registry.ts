// Nơi lõi lấy hiện thực của connector (constitution III).

import type { ContentConnector, LlmConnector, SchedulerConnector, SourceConnector } from './ports'

export interface ConnectorKinds {
  source: SourceConnector
  content: ContentConnector
  llm: LlmConnector
  scheduler: SchedulerConnector
}
export type ConnectorKind = keyof ConnectorKinds

export class ConnectorRegistry {
  private readonly connectors = new Map<string, ConnectorKinds[ConnectorKind]>()

  register(connector: ConnectorKinds[ConnectorKind]): void {
    const key = `${connector.kind}:${connector.id}`
    if (this.connectors.has(key)) throw new Error(`Connector đã được đăng ký: ${key}`)
    this.connectors.set(key, connector)
  }

  get<K extends ConnectorKind>(kind: K, id: string): ConnectorKinds[K] | undefined {
    return this.connectors.get(`${kind}:${id}`) as ConnectorKinds[K] | undefined
  }

  /** Theo thứ tự đăng ký. */
  list<K extends ConnectorKind>(kind: K): ConnectorKinds[K][] {
    return [...this.connectors.values()].filter(
      (connector): connector is ConnectorKinds[K] => connector.kind === kind,
    )
  }
}
