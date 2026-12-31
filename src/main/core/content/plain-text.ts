import { JSDOM } from 'jsdom'

const BLOCK_ELEMENTS =
  'address,article,aside,blockquote,br,dd,div,dl,dt,figcaption,figure,footer,h1,h2,h3,h4,h5,h6,header,hr,li,main,nav,ol,p,pre,section,table,tr,ul'

/** HTML thành văn bản thuần, mỗi khối một dòng. `fragment` không chạy script và không tải tài nguyên. */
export function toPlainText(html: string): string {
  const fragment = JSDOM.fragment(html)
  for (const node of fragment.querySelectorAll('script,style,noscript,template')) node.remove()
  for (const node of fragment.querySelectorAll(BLOCK_ELEMENTS)) {
    node.before('\n')
    node.after('\n')
  }
  return (fragment.textContent ?? '')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n[\n ]*/g, '\n')
    .trim()
}
