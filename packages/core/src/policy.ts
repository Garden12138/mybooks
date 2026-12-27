export type WriteTarget = {
  visibility: 'public' | 'private' | 'unknown'
  id: string
  branch: string
  tokenPresent: boolean
  expectedId: string
  expectedBranch: string
}

export function assessWrite(target: WriteTarget): { ok: boolean; code: string; message: string } {
  if (!target.tokenPresent) return { ok: false, code: 'unauthorized', message: '没有写权限，阅读和本机记录仍可用' }
  if (target.visibility !== 'private') return { ok: false, code: 'visibility', message: '目标不是已确认的私有库，已拒绝写入' }
  if (target.id !== target.expectedId || target.branch !== target.expectedBranch) {
    return { ok: false, code: 'target-changed', message: '仓库或分支与确认时不一致' }
  }
  return { ok: true, code: 'ready', message: '目标、分支和私有性已复核' }
}

export function redact(text: string): string {
  return text
    .replace(/ghp_[A-Za-z0-9]+/g, '[redacted]')
    .replace(/github_pat_[A-Za-z0-9_]+/g, '[redacted]')
    .replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, 'Bearer [redacted]')
}

export type MemoryQuestion = {
  id: string
  articleId: string
  prompt: string
  quote?: string
  status: 'draft' | 'handed_off' | 'answered' | 'reviewed'
  mastery: 'unknown' | 'needs_help' | 'partial' | 'verified'
  consent: boolean
  evidence?: string
}

export function handoffQuestion(question: MemoryQuestion): { upload: false; question: MemoryQuestion } {
  return { upload: false, question: { ...question, status: 'handed_off', mastery: 'unknown' } }
}

export function importAnswer(existing: MemoryQuestion[], incoming: MemoryQuestion): { questions: MemoryQuestion[]; note: string } {
  if (!incoming.consent) return { questions: existing, note: '未同意，不接收' }
  const prior = existing.find((item) => item.id === incoming.id)
  if (prior && prior.prompt === incoming.prompt && prior.status === incoming.status) {
    return { questions: existing, note: '同一事件只收一次' }
  }
  if (prior && prior.prompt !== incoming.prompt) {
    return { questions: [...existing, { ...incoming, id: `${incoming.id}-conflict`, mastery: 'unknown' }], note: '冲突留待核对' }
  }
  const mastery = incoming.evidence ? incoming.mastery : 'unknown'
  return { questions: [...existing, { ...incoming, mastery }], note: '已在本地记下确认过的答复' }
}

export function topicsFrom(questions: MemoryQuestion[]): { id: string; prompt: string }[] {
  return questions
    .filter((item) => item.consent && (item.status === 'answered' || item.status === 'reviewed'))
    .map((item) => ({ id: item.id, prompt: item.prompt.slice(0, 80) }))
}

export function canPublishWithoutMemory(): boolean {
  return true
}
