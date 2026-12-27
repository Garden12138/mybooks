const DROP = new Set([
  'script', 'iframe', 'object', 'embed', 'form', 'link', 'meta', 'base', 'frame', 'frameset',
  'applet', 'input', 'textarea', 'select', 'button', 'noscript', 'svg',
])

export function sanitizeHtml(input: string): string {
  let source = input.replace(/<!--[\s\S]*?-->/g, '')
  source = source.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
  source = source.replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, '')
  source = source.replace(/<style\b[^>]*>([\s\S]*?)<\/style>/gi, (_all, css) => `<style>${cleanCss(String(css))}</style>`)
  source = source.replace(/<\/?([a-zA-Z0-9:-]+)(\s[^<>]*)?>/g, (full, rawTag: string, rawAttrs = '') => {
    const tag = rawTag.toLowerCase()
    if (DROP.has(tag)) return ''
    if (full.startsWith('</')) return `</${tag}>`
    return `<${tag}${cleanAttrs(String(rawAttrs))}>`
  })
  return source
}

function cleanCss(css: string): string {
  return css
    .replace(/@import[^;]*;?/gi, '')
    .replace(/expression\s*\([^)]*\)/gi, 'none')
    .replace(/url\s*\([^)]*\)/gi, 'none')
    .replace(/-moz-binding\s*:[^;]*/gi, '')
}

function cleanAttrs(raw: string): string {
  const attrs = raw.match(/([:@a-zA-Z0-9_-]+)\s*=\s*("[^"]*"|'[^']*'|[^\s"'>]+)/g) ?? []
  const kept: string[] = []
  for (const attr of attrs) {
    const eq = attr.indexOf('=')
    const name = attr.slice(0, eq).trim().toLowerCase()
    let value = attr.slice(eq + 1).trim()
    if (name.startsWith('on')) continue
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    const lowered = value.trim().toLowerCase()
    if (name === 'href' && (lowered.startsWith('http:') || lowered.startsWith('https:'))) {
      kept.push(` data-external="${value.replace(/"/g, '&quot;')}"`)
      continue
    }
    if (name === 'href' || name === 'src' || name === 'action') {
      if (lowered.startsWith('javascript:') || lowered.startsWith('file:') || lowered.startsWith('data:') && !lowered.startsWith('data:image/')) continue
      if (lowered.startsWith('http:') || lowered.startsWith('https:') || lowered.startsWith('//')) continue
    }
    if (name === 'style') value = cleanCss(value)
    kept.push(` ${name}="${value.replace(/"/g, '&quot;')}"`)
  }
  return kept.join('')
}

export type Quiz = { prompt: string; options: string[]; correct: number }

export function extractQuiz(html: string): Quiz | null {
  const section = html.match(/<section\b[^>]*data-mb-quiz="single"[^>]*>([\s\S]*?)<\/section>/i)
  if (!section) return null
  const body = section[1]
  const prompt = body.match(/<p\b[^>]*>([\s\S]*?)<\/p>/i)?.[1]?.replace(/<[^>]+>/g, '').trim() ?? ''
  const options = [...body.matchAll(/<li>([\s\S]*?)<\/li>/gi)].map((item) => item[1].replace(/<[^>]+>/g, '').trim())
  const correct = Number(body.match(/data-correct="(\d+)"/)?.[1] ?? '0')
  if (!prompt || options.length < 2) return null
  return { prompt, options, correct }
}

export type Block = { id: string; text: string }

export function migrateLocator(
  locator: { blockId: string; offset: number; percent: number },
  blocks: Block[],
  quote: string,
  revision: number,
): { blockId: string; offset: number; percent: number; revision: number; approx: boolean } {
  if (blocks.some((block) => block.id === locator.blockId)) {
    return { ...locator, revision, approx: false }
  }
  const hits = blocks.filter((block) => quote && block.text.includes(quote))
  if (hits.length === 1) return { blockId: hits[0].id, offset: 0, percent: locator.percent, revision, approx: false }
  return { ...locator, revision, approx: true }
}
