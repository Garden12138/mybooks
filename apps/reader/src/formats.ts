import { sanitizeHtml } from '@core/html.ts'
import { openEpub } from '@core/epub.ts'
import { marked } from 'marked'

export type Block = { id: string; text: string; html: string }

export async function articleHtml(format: string, bytes: Uint8Array): Promise<{ html: string; note?: string }> {
  if (format === 'txt') {
    const text = decode(bytes)
    const broken = (text.match(/\uFFFD/g) ?? []).length > 3
    const html = text.split(/\n{2,}|\n/).filter(Boolean).map((line, index) => `<p id="p${index}">${escapeHtml(line)}</p>`).join('')
    return { html, note: broken ? '这段文字可能不是 UTF-8，可以换编码再试' : undefined }
  }
  if (format === 'md') {
    const rendered = await marked.parse(decode(bytes))
    return { html: sanitizeHtml(String(rendered)) }
  }
  if (format === 'html') return { html: sanitizeHtml(decode(bytes)) }
  if (format === 'epub') {
    const opened = openEpub(bytes)
    if (opened.error) return { html: `<p>${escapeHtml(opened.error)}</p>`, note: opened.error }
    const html = opened.chapters.map((chapter) => `<section id="epub-${chapter.href.replace(/[^a-z0-9]+/gi, '-')}">${chapter.html}</section>`).join('')
    return { html, note: opened.fixed ? '这是固定版式，按原页显示' : undefined }
  }
  return { html: '', note: 'pdf' }
}

export function indexBlocks(doc: Document) {
  const nodes = Array.from(doc.body.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6,p,li,pre,blockquote,figcaption,tr'))
    .filter(node => !node.closest('section[data-mb-quiz="single"]') && !node.querySelector('p,li,pre,blockquote') && node.textContent?.trim())
  const seen = new Set<string>()
  nodes.forEach((node,index) => {
    if (!node.id || seen.has(node.id)) {
      let id = 'b' + index
      while (seen.has(id) || doc.getElementById(id)) id += '-'
      node.id = id
    }
    seen.add(node.id)
    node.setAttribute('data-mb-block', '')
  })
  return nodes
}

export function blocksFrom(html: string): Block[] {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  return indexBlocks(doc).map((node, index) => ({
    id: (node as HTMLElement).id || `b${index}`,
    text: node.textContent?.trim() || '',
    html: (node as HTMLElement).outerHTML,
  })).filter((block) => block.text)
}

export async function pdfPages(bytes: Uint8Array): Promise<{ text: string; page: number }[]> {
  const pdfjs = await import('pdfjs-dist')
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  const doc = await pdfjs.getDocument({ data: bytes.slice(0) }).promise
  const pages: { text: string; page: number }[] = []
  for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
    const page = await doc.getPage(pageNumber)
    const content = await page.getTextContent()
    const text = content.items.map((item) => ('str' in item ? item.str : '')).join(' ').trim()
    pages.push({ page: pageNumber, text })
  }
  return pages
}

export async function paintPdf(bytes: Uint8Array, host: HTMLElement, scale: number) {
  const pdfjs = await import('pdfjs-dist')
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  const doc = await pdfjs.getDocument({ data: bytes.slice(0) }).promise
  host.replaceChildren()
  for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
    const page = await doc.getPage(pageNumber)
    const viewport = page.getViewport({ scale })
    const canvas = document.createElement('canvas')
    canvas.width = viewport.width
    canvas.height = viewport.height
    host.append(canvas)
    await page.render({ canvasContext: canvas.getContext('2d') as CanvasRenderingContext2D, viewport }).promise
  }
}

function decode(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes)
  }
}

export function escapeHtml(text: string): string {
  return text.replace(/[&<>]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[char] as string))
}
