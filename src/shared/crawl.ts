// Lần crawl và tiến độ (data-model.md, CrawlRun).

import * as z from 'zod'
import { SUMMARY_STOP_REASONS } from './llm'

const id = z.int().positive()
const count = z.int().nonnegative()

export const CRAWL_TRIGGERS = ['manual', 'scheduled'] as const
export type CrawlTrigger = (typeof CRAWL_TRIGGERS)[number]

export const CRAWL_STATES = ['running', 'completed', 'interrupted'] as const
export type CrawlState = (typeof CRAWL_STATES)[number]

export const sourceFailureSchema = z.strictObject({
  sourceId: id,
  sourceName: z.string(),
  code: z.enum(['network', 'not_a_feed', 'internal']),
  message: z.string(),
})
export type SourceFailure = z.infer<typeof sourceFailureSchema>

export const crawlRunSchema = z.strictObject({
  id,
  trigger: z.enum(CRAWL_TRIGGERS),
  state: z.enum(CRAWL_STATES),
  startedAt: z.int(),
  finishedAt: z.int().nullable(),
  newCount: count,
  duplicateCount: count,
  skippedCount: count,
  sourceErrors: z.array(sourceFailureSchema),
  summaryStopReason: z.enum(SUMMARY_STOP_REASONS).nullable(),
})
export type CrawlRun = z.infer<typeof crawlRunSchema>

export const crawlProgressSchema = z.strictObject({
  doneSources: count,
  totalSources: count,
  newCount: count,
})
export type CrawlProgress = z.infer<typeof crawlProgressSchema>

export const crawlStatusSchema = z.strictObject({
  current: crawlProgressSchema.nullable(),
  /** Mới nhất đứng đầu. */
  recent: z.array(crawlRunSchema),
})
export type CrawlStatus = z.infer<typeof crawlStatusSchema>
