/** Chỉ `http` và `https` được tải, điều hướng tới hoặc mở bằng trình duyệt. */
export function isWebUrl(url: string): boolean {
  const protocol = URL.parse(url)?.protocol
  return protocol === 'http:' || protocol === 'https:'
}
