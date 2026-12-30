// Kiểu của bài viết dùng chung (data-model.md, Article). T031 bổ sung các schema Zod.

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
