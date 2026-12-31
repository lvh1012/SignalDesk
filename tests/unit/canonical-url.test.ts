import { describe, expect, it } from 'vitest'
import { canonicalizeUrl } from '../../src/main/core/crawl/canonical-url'

describe('chuẩn hóa URL', () => {
  it.each([
    ['viết thường scheme và host, giữ hoa thường của path', 'HTTPS://Example.COM/Bai/A', 'https://example.com/Bai/A'],
    ['bỏ cổng mặc định của http', 'http://example.com:80/a', 'http://example.com/a'],
    ['bỏ cổng mặc định của https', 'https://example.com:443/a', 'https://example.com/a'],
    ['giữ cổng khác mặc định', 'https://example.com:8443/a', 'https://example.com:8443/a'],
    ['bỏ phần neo', 'https://example.com/a#binh-luan', 'https://example.com/a'],
    [
      'bỏ tham số theo dõi và cả dấu ? thừa',
      'https://example.com/a?utm_source=rss&utm_medium=x&fbclid=1&gclid=2&mc_cid=3&mc_eid=4&UTM_Campaign=5',
      'https://example.com/a',
    ],
    [
      'giữ và sắp xếp tham số xác định bài',
      'https://example.com/?p=123&utm_source=rss&lang=vi',
      'https://example.com/?lang=vi&p=123',
    ],
    [
      'giữ nguyên cách mã hóa của tham số còn lại',
      'https://example.com/a?q=a%20b&t=%E9&flag',
      'https://example.com/a?flag&q=a%20b&t=%E9',
    ],
  ])('%s', (_name, input, expected) => {
    expect(canonicalizeUrl(input)).toBe(expected)
  })

  it('hai tham số xác định bài khác nhau cho hai URL khác nhau', () => {
    expect(canonicalizeUrl('https://example.com/?id=1')).not.toBe(
      canonicalizeUrl('https://example.com/?id=2'),
    )
  })

  it.each(['', 'khong phai url', 'javascript:alert(1)', 'file:///c:/a', 'mailto:a@b.c'])(
    'trả null cho %j',
    (input) => {
      expect(canonicalizeUrl(input)).toBeNull()
    },
  )
})
