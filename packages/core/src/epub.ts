import { unzipSync } from 'fflate'
import { sanitizeHtml } from './html.ts'

export type Chapter = { href: string; title: string; html: string }

const MAX_FILES = 40
const MAX_TOTAL = 2 * 1024 * 1024

export function openEpub(bytes: Uint8Array): { chapters: Chapter[]; fixed: boolean; error?: string } {
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(bytes)
  } catch {
    return { chapters: [], fixed: false, error: 'EPUB 无法展开' }
  }
  const names = Object.keys(files)
  if (names.length > MAX_FILES) return { chapters: [], fixed: false, error: 'EPUB 条目过多' }
  let total = 0
  for (const name of names) {
    if (name.includes('..') || name.startsWith('/') || name.includes('\\')) {
      return { chapters: [], fixed: false, error: 'EPUB 路径不合法' }
    }
    total += files[name].byteLength
  }
  if (total > MAX_TOTAL) return { chapters: [], fixed: false, error: 'EPUB 展开体积超限' }
  if (names.some((name) => name.toLowerCase().endsWith('encryption.xml'))) {
    return { chapters: [], fixed: false, error: '这份 EPUB 带有加密或 DRM，不能打开' }
  }
  const container = text(files['META-INF/container.xml'])
  const opfPath = container.match(/full-path="([^"]+)"/)?.[1]
  if (!opfPath || opfPath.includes('..')) return { chapters: [], fixed: false, error: '找不到内容清单' }
  const opf = text(files[opfPath])
  if (!opf) return { chapters: [], fixed: false, error: '内容清单缺失' }
  const fixed = /rendition:layout[^>]*>pre-paginated/i.test(opf) || /properties="[^"]*pre-paginated/.test(opf)
  const dir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : ''
  const manifest = new Map<string, string>()
  for (const match of opf.matchAll(/<item\b[^>]*>/g)) {
    const tag = match[0]
    const id = tag.match(/\bid="([^"]+)"/)?.[1]
    const href = tag.match(/\bhref="([^"]+)"/)?.[1]
    if (id && href) manifest.set(id, href)
  }
  const chapters: Chapter[] = []
  for (const match of opf.matchAll(/<itemref\b[^>]*idref="([^"]+)"[^>]*>/g)) {
    const href = manifest.get(match[1])
    if (!href || href.includes('..')) return { chapters: [], fixed, error: '章节路径不安全' }
    const full = decodeURIComponent(`${dir}${href}`)
    const html = text(files[full])
    if (!html) return { chapters: [], fixed, error: `缺少章节 ${href}` }
    const title = html.match(/<title>([\s\S]*?)<\/title>/i)?.[1]?.trim() || href
    chapters.push({ href, title, html: sanitizeHtml(html) })
  }
  if (!chapters.length) return { chapters: [], fixed, error: 'EPUB 没有可读章节' }
  return { chapters, fixed }
}

function text(bytes?: Uint8Array): string {
  if (!bytes) return ''
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes)
}
