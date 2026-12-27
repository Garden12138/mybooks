import fs from 'node:fs'
import { createMcp } from './handler.ts'

const library = process.env.MYBOOKS_LIBRARY
const source = process.env.MYBOOKS_SOURCE_DEMO
if (!library || !source) {
  process.stderr.write('需要 MYBOOKS_LIBRARY 与 MYBOOKS_SOURCE_DEMO\n')
  process.exit(4)
}
const mcp = createMcp({ libraryRoot: library, sources: { demo: source } })
let buffer = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (chunk) => {
  buffer += chunk
  const lines = buffer.split('\n')
  buffer = lines.pop() ?? ''
  for (const line of lines) {
    if (!line.trim()) continue
    void handle(line)
  }
})

async function handle(line: string) {
  try {
    const message = JSON.parse(line) as unknown
    const response = await mcp.handle(message)
    process.stdout.write(`${JSON.stringify(response)}\n`)
  } catch (error) {
    process.stderr.write(`${(error as Error).message}\n`)
  }
}

void fs
