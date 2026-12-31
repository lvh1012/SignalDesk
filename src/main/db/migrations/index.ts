import type { Migration } from '../migrate'
import { sourcesArticles } from './001-sources-articles'
import { briefsSettings } from './002-briefs-settings'

/** Theo thứ tự `version`. */
export const migrations: readonly Migration[] = [sourcesArticles, briefsSettings]
