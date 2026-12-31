// Nguồn RSS (data-model.md, Source).

import * as z from 'zod'

const id = z.int().positive()
const name = z.string().trim().min(1).max(200)
const feedUrl = z.url({ protocol: /^https?$/ }).max(2000)

export const sourceSchema = z.strictObject({
  id,
  name,
  feedUrl: z.string(),
  enabled: z.boolean(),
  lastCrawledAt: z.int().nullable(),
  lastError: z.string().nullable(),
  lastWarning: z.string().nullable(),
})
export type Source = z.infer<typeof sourceSchema>

export const sourceCreateSchema = z.strictObject({ feedUrl, name: name.optional() })
export type SourceCreate = z.infer<typeof sourceCreateSchema>

export const sourceUpdateSchema = z.strictObject({
  id,
  name: name.optional(),
  feedUrl: feedUrl.optional(),
})
export type SourceUpdate = z.infer<typeof sourceUpdateSchema>
