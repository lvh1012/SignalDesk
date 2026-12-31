// Điểm lắp ráp: nơi duy nhất được import connector cụ thể (constitution III).

import type { ConnectorRegistry } from '../core/registry'
import { createRssSource, type Fetch } from './source-rss'

export function registerConnectors(registry: ConnectorRegistry, fetch?: Fetch): void {
  // US2 thêm `http`, `browser`, `anthropic-api`; US3 thêm `claude-code`;
  // US5 thêm `windows-task`, chỉ trên Windows.
  registry.register(createRssSource(fetch))
}
