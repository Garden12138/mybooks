import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

export default defineConfig({
  root: path.resolve('apps/reader'),
  base: './',
  plugins: [react(), {
    name: 'mybooks-static-shell',
    apply: 'build',
    writeBundle(options) {
      const root = options.dir || path.resolve('apps/reader/dist')
      const index = readFileSync(path.join(root, 'index.html'), 'utf8')
      const resources = Array.from(index.matchAll(/(?:src|href)="(\.\/assets\/[^"]+\.(?:js|css))"/g), m => m[1])
      if (!resources.length) throw new Error('Missing reader entry assets')
      const template = readFileSync(path.resolve('apps/reader/public/sw.js'), 'utf8')
      const id = createHash('sha256').update(index + template).digest('hex').slice(0, 16)
      writeFileSync(path.join(root, 'sw.js'), template.replace('__BUILD_ID__', id)
        .replace('/*ENTRY_ASSETS*/', resources.map(value => JSON.stringify(value)).join(',')))
    },
  }],
  resolve: {
    alias: {
      '@core': path.resolve('packages/core/src'),
    },
  },
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
  build: {
    outDir: path.resolve('apps/reader/dist'),
    emptyOutDir: true,
  },
})
