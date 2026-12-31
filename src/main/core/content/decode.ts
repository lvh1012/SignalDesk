/** Chọn bảng mã theo BOM, header HTTP, rồi khai báo trong tài liệu: XML (RFC 7303) hoặc thẻ meta. */
export function decodeText(bytes: Uint8Array, contentType: string | null): string {
  const bom =
    bytes[0] === 0xff && bytes[1] === 0xfe
      ? 'utf-16le'
      : bytes[0] === 0xfe && bytes[1] === 0xff
        ? 'utf-16be'
        : bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
          ? 'utf-8'
          : undefined
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 2048))
  const label =
    bom ??
    contentType?.match(/charset\s*=\s*["']?([\w.:-]+)/i)?.[1] ??
    head.match(/^<\?xml[^>]*\sencoding\s*=\s*["']([\w.:-]+)["']/)?.[1] ??
    head.match(/<meta[^>]+charset\s*=\s*["']?([\w.:-]+)/i)?.[1]
  try {
    return new TextDecoder(label ?? 'utf-8').decode(bytes)
  } catch {
    return new TextDecoder().decode(bytes)
  }
}
