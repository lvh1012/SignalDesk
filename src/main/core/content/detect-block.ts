// Nhận diện trang chặn, paywall và trang lỗi để không coi đó là toàn văn (FR-016, research.md R6).

import type { ContentFailure } from '../../../shared/article'
import type { ExtractedPage } from './extractor'

const MIN_TEXT = 500
/** Trang dài hơn mức này mà có câu mời đăng ký thì thường là lời quảng cáo, không phải paywall. */
const PAYWALL_TEXT = 1500
// Trang đầy đủ thường ngắn hơn feed toàn văn một chút vì bị lược chú thích, nên chừa sai số.
const FEED_RATIO = 0.8

const CHALLENGE_TITLE =
  /^\s*(just a moment|attention required|access denied|are you a robot|verify(ing)? (that )?you are (a )?human|security check)/i
const CHALLENGE_MARKUP =
  /cf-challenge|cf_chl_opt|challenge-form|cf-browser-verification|px-captcha|captcha-delivery\.com/i
const DECLARED_PAID = /"isAccessibleForFree"\s*:\s*"?false/i
const PAYWALL_PHRASE =
  /subscribe (now )?to (continue|read|keep reading)|this post is for (paid )?subscribers|become a (paid )?(member|subscriber) to (continue|read)|member-only story/i

export const isChallengeTitle = (title: string) => CHALLENGE_TITLE.test(title)

/** Lý do thất bại theo mã HTTP, hoặc null nếu mã không báo lỗi. */
export function statusFailure(status: number): ContentFailure | null {
  if (status < 400) return null
  return [401, 403, 429, 503].includes(status) ? 'blocked' : 'http_error'
}

const words = (text: string) =>
  new Set(text.normalize('NFC').toLocaleLowerCase('vi').match(/[\p{L}\p{N}]+/gu) ?? [])

/** Ít nhất nửa số từ của tiêu đề trong feed có trong tiêu đề của trang. */
function titleMatches(feedTitle: string, titles: readonly string[]): boolean {
  const expected = [...words(feedTitle)]
  const found = words(titles.join(' '))
  return expected.filter((word) => found.has(word)).length >= expected.length / 2
}

export function detectBlock(
  html: string,
  page: ExtractedPage,
  feed: { title: string; content: string },
): ContentFailure | null {
  const short = page.text.length < MIN_TEXT
  if (isChallengeTitle(page.pageTitle) || (short && CHALLENGE_MARKUP.test(html))) return 'challenge'
  if (DECLARED_PAID.test(html) || (page.text.length < PAYWALL_TEXT && PAYWALL_PHRASE.test(html))) {
    return 'paywall'
  }
  if (short || page.text.length < feed.content.length * FEED_RATIO) return 'not_article'
  return titleMatches(feed.title, page.titles) ? null : 'not_article'
}
