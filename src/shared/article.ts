// Bài viết (data-model.md, Article).

import * as z from 'zod'
import { briefSchema, CONTENT_KINDS } from './brief'

const id = z.int().positive()

/** Lý do không lấy được toàn văn (`Article.content_failure`). */
export const CONTENT_FAILURES = [
  'blocked',
  'challenge',
  'paywall',
  'timeout',
  'http_error',
  'not_article',
  'no_url',
] as const
export type ContentFailure = (typeof CONTENT_FAILURES)[number]

export const ARTICLE_STATUSES = [
  'pending',
  'summarizing',
  'summarized',
  'failed',
  'insufficient',
] as const
export type ArticleStatus = (typeof ARTICLE_STATUSES)[number]

/** Vị trí của mục cuối trang trước, theo thứ tự mới đến cũ. */
const cursor = z.strictObject({ publishedAt: z.int(), id })

export const articleFilterSchema = z.strictObject({
  sourceId: id.optional(),
  status: z.enum(ARTICLE_STATUSES).optional(),
  cursor: cursor.optional(),
  limit: z.int().min(1).max(100),
})
export type ArticleFilter = z.infer<typeof articleFilterSchema>

export const articleItemSchema = z.strictObject({
  id,
  sourceId: id,
  sourceName: z.string(),
  title: z.string(),
  publishedAt: z.int(),
  status: z.enum(ARTICLE_STATUSES),
})
export type ArticleItem = z.infer<typeof articleItemSchema>

export const articlePageSchema = z.strictObject({
  items: z.array(articleItemSchema),
  nextCursor: cursor.nullable(),
})
export type ArticlePage = z.infer<typeof articlePageSchema>

export const articleDetailSchema = articleItemSchema.extend({
  url: z.string().nullable(),
  /** Văn bản thuần: toàn văn nếu có, nếu không là nội dung feed. */
  content: z.string(),
  contentKind: z.enum(CONTENT_KINDS),
  contentFailure: z.enum(CONTENT_FAILURES).nullable(),
  statusReason: z.string().nullable(),
  brief: briefSchema.nullable(),
})
export type ArticleDetail = z.infer<typeof articleDetailSchema>
