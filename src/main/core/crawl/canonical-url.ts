// Khóa chống trùng theo URL (data-model.md, "Chuẩn hóa URL").

import { isWebUrl } from '../../../shared/url'

const TRACKING_PARAM = /^(utm_.*|fbclid|gclid|mc_cid|mc_eid)$/i

/** Trả null nếu không phải URL `http` hoặc `https`. */
export function canonicalizeUrl(raw: string): string | null {
  if (!isWebUrl(raw)) return null
  // `URL` đã viết thường scheme, host và bỏ cổng mặc định.
  const url = new URL(raw)
  url.hash = ''
  // Không dùng `searchParams`: nó mã hóa lại giá trị, có thể làm hai bài khác nhau thành trùng.
  url.search = url.search
    .slice(1)
    .split('&')
    .filter((pair) => pair && !TRACKING_PARAM.test(pair.split('=', 1)[0]!))
    .sort()
    .join('&')
  return url.href
}
