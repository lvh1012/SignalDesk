import type { Migration } from '../migrate'
import { sourcesArticles } from './001-sources-articles'

/** Theo thứ tự `version`. */
export const migrations: readonly Migration[] = [sourcesArticles]
