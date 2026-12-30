// Điểm lắp ráp: nơi duy nhất được import connector cụ thể (constitution III).

import type { ConnectorRegistry } from '../core/registry'

export function registerConnectors(_registry: ConnectorRegistry): void {
  // Chưa có connector nào. US1 thêm `rss`; US2 thêm `http`, `browser`, `anthropic-api`;
  // US3 thêm `claude-code`; US5 thêm `windows-task`, chỉ trên Windows.
}
