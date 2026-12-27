import { stableString } from './bytes.ts'

export const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/
export const FORMATS = ['html', 'md', 'txt', 'epub', 'pdf'] as const
export const HTML_LIMIT = 12 * 1024 * 1024
export const META_LIMIT = 16 * 1024

export type Format = (typeof FORMATS)[number]
export type Cover =
  | { type: 'template' | 'extract' }
  | { type: 'agent' | 'custom'; path: string }

export type Publication = {
  schemaVersion: 1
  id: string
  revision: number
  kind: 'single' | 'chapter' | 'issue'
  workId: string
  workTitle: string
  title: string
  summary?: string
  topic?: string
  agent: string
  date: string
  format: Format
  presentation: 'book' | 'newspaper' | 'magazine' | 'report'
  position?: number
  cover: Cover
  sha256: string
}

export type Problem = { code: string; field?: string; message: string }

const COVER_PATH = /^assets\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+[.](png|jpg|webp)$/

export function validatePublication(input: unknown, bodyBytes: number): Problem | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { code: 'invalid', message: '元数据必须是对象' }
  }
  const meta = input as Record<string, unknown>
  const allowed = new Set([
    'schemaVersion', 'id', 'revision', 'kind', 'workId', 'workTitle', 'title', 'summary',
    'topic', 'agent', 'date', 'format', 'presentation', 'position', 'cover', 'sha256',
  ])
  for (const key of Object.keys(meta)) {
    if (!allowed.has(key)) return { code: 'invalid', field: key, message: `未知字段 ${key}` }
  }
  if (meta.schemaVersion !== 1) return { code: 'invalid', field: 'schemaVersion', message: '仅接受协议版本 1' }
  if (typeof meta.id !== 'string' || !ID_RE.test(meta.id)) return { code: 'invalid', field: 'id', message: 'ID 不合法' }
  if (!Number.isInteger(meta.revision) || (meta.revision as number) < 1) {
    return { code: 'invalid', field: 'revision', message: '修订号必须是正整数' }
  }
  if (meta.kind !== 'single' && meta.kind !== 'chapter' && meta.kind !== 'issue') {
    return { code: 'invalid', field: 'kind', message: 'kind 不合法' }
  }
  if (typeof meta.workId !== 'string' || !ID_RE.test(meta.workId)) {
    return { code: 'invalid', field: 'workId', message: 'workId 不合法' }
  }
  for (const field of ['workTitle', 'title', 'agent'] as const) {
    const value = meta[field]
    if (typeof value !== 'string' || value.length < 1 || value.length > (field === 'agent' ? 60 : 240)) {
      return { code: 'invalid', field, message: `${field} 不合法` }
    }
  }
  if (meta.summary !== undefined && (typeof meta.summary !== 'string' || meta.summary.length < 1 || meta.summary.length > 480)) {
    return { code: 'invalid', field: 'summary', message: 'summary 不合法' }
  }
  if (meta.topic !== undefined && (typeof meta.topic !== 'string' || meta.topic.length < 1 || meta.topic.length > 80)) {
    return { code: 'invalid', field: 'topic', message: 'topic 不合法' }
  }
  if (typeof meta.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(meta.date)) {
    return { code: 'invalid', field: 'date', message: '日期须为 YYYY-MM-DD' }
  }
  if (!FORMATS.includes(meta.format as Format)) return { code: 'invalid', field: 'format', message: '格式不支持' }
  if (!['book', 'newspaper', 'magazine', 'report'].includes(String(meta.presentation))) {
    return { code: 'invalid', field: 'presentation', message: '外观不支持' }
  }
  if (typeof meta.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(meta.sha256)) {
    return { code: 'invalid', field: 'sha256', message: '摘要不合法' }
  }
  if (meta.kind === 'single') {
    if ('position' in meta) return { code: 'invalid', field: 'position', message: '独立作品不能带序号' }
  } else if (!Number.isInteger(meta.position) || (meta.position as number) < 1) {
    return { code: 'invalid', field: 'position', message: '章节或期次需要正整数序号' }
  }
  const coverError = validateCover(meta.cover)
  if (coverError) return coverError
  const format = meta.format as Format
  const limit = format === 'html' ? HTML_LIMIT : 80 * 1024 * 1024
  if (bodyBytes > limit) return { code: 'invalid', field: 'body', message: `${format} 超过体积上限` }
  return null
}

function validateCover(cover: unknown): Problem | null {
  if (!cover || typeof cover !== 'object' || Array.isArray(cover)) {
    return { code: 'invalid', field: 'cover', message: '封面不合法' }
  }
  const record = cover as Record<string, unknown>
  const keys = Object.keys(record)
  if (keys.some((key) => key !== 'type' && key !== 'path')) {
    return { code: 'invalid', field: 'cover', message: '封面含未知字段' }
  }
  if (!['template', 'agent', 'custom', 'extract'].includes(String(record.type))) {
    return { code: 'invalid', field: 'cover', message: '封面类型不支持' }
  }
  if (record.type === 'agent' || record.type === 'custom') {
    if (typeof record.path !== 'string' || !COVER_PATH.test(record.path)) {
      return { code: 'invalid', field: 'cover', message: '生成封面需要合法的 assets 路径' }
    }
  } else if ('path' in record) {
    return { code: 'invalid', field: 'cover', message: '模板封面不接受路径' }
  }
  return null
}

export function asPublication(input: unknown, bodyBytes: number): { meta: Publication } | { problem: Problem } {
  const problem = validatePublication(input, bodyBytes)
  if (problem) return { problem }
  return { meta: input as Publication }
}

export function fingerprint(meta: Publication): string {
  const { revision: _revision, ...rest } = meta
  return stableString(rest)
}

export function bookPath(id: string, format: Format): string {
  if (!ID_RE.test(id)) throw new Error('bad-id')
  return `books/${id}.${format}`
}

export function metaPath(id: string): string {
  if (!ID_RE.test(id)) throw new Error('bad-id')
  return `books/${id}.json`
}
