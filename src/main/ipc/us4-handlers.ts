// Handler của US4: template tin ngắn (contracts/ipc.md).

import type { us4Channels } from '../../shared/ipc'
import type { SettingsRepo } from '../db/settings-repo'
import type { Handlers } from './router'

export function createUs4Handlers(settings: SettingsRepo): Handlers<typeof us4Channels> {
  return {
    'template.get': () => settings.getTemplate(),
    'template.save': (template) => settings.saveTemplate(template),
    'template.reset': () => settings.resetTemplate(),
  }
}
