import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'

export default defineConfig({
  root: path.resolve('apps/reader'),
  base: './',
  plugins: [react()],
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
