// Chặn yêu cầu tới địa chỉ nội bộ từ phiên tải trang bài viết (research.md R9).

import { BlockList, isIP } from 'node:net'

export type Resolve = (hostname: string) => Promise<string[]>

const privateRanges = new BlockList()
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  privateRanges.addSubnet(network, prefix, 'ipv4')
}
for (const [network, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const) {
  privateRanges.addSubnet(network, prefix, 'ipv6')
}

/** `allowedHosts` chứa `host:port` được phép dù là nội bộ. Không phân giải được thì từ chối. */
export async function isRequestAllowed(
  rawUrl: string,
  allowedHosts: { has(host: string): boolean },
  resolve: Resolve,
): Promise<boolean> {
  const url = URL.parse(rawUrl)
  if (!url || !/^(https?|wss?):$/.test(url.protocol)) return false
  if (allowedHosts.has(url.host)) return true
  const hostname = url.hostname.replace(/^\[|\]$/g, '')
  const addresses = isIP(hostname) ? [hostname] : await resolve(hostname).catch(() => [])
  return (
    addresses.length > 0 &&
    addresses.every((address) => {
      const family = isIP(address)
      // BlockList cũng so địa chỉ IPv4 bọc trong IPv6 với các dải IPv4.
      return family !== 0 && !privateRanges.check(address, family === 6 ? 'ipv6' : 'ipv4')
    })
  )
}
