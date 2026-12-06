/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath, URL } from 'node:url'
import { realpathSync } from 'node:fs'
import { join } from 'node:path'

// On Windows the same folder can be reached as `e:\...` or `E:\...` depending
// on how the terminal was opened, while Node resolves Vite's own files to the
// real on-disk casing. Mixed casing makes Vite load each module twice, which
// ships two React copies and crashes hooks ("reading 'useRef'"). Using the real
// path for root and aliases keeps every module ID identical.
// (Vitest needs the same at process level: see scripts/vitest.mjs.)
const rootDir = realpathSync.native(fileURLToPath(new URL('.', import.meta.url)))

export default defineConfig({
  root: rootDir,
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': join(rootDir, 'src') },
  },
  worker: { format: 'es' },
  optimizeDeps: {
    // Heavy, lazily loaded libraries — keep them out of the dev pre-bundle scan
    exclude: ['@huggingface/transformers'],
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    // Read by scripts/prerender-seo.mjs to preload each page's chunk, then deleted.
    manifest: true,
    chunkSizeWarningLimit: 900,
    rolldownOptions: {
      output: {
        // Explicit vendor groups. Each group also pulls in its dependencies, so
        // priority decides who owns shared packages: React must always be claimed
        // first by its own chunk, otherwise a group like `dnd` can capture it and
        // the app ends up with two React copies ("Cannot read properties of null
        // (reading 'useRef')"). The old `manualChunks` function had no priorities,
        // which made that outcome depend on build order.
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|react-router|scheduler)[\\/]/, priority: 100 },
            { name: 'radix', test: /node_modules[\\/](radix-ui|@radix-ui)[\\/]/, priority: 90 },
            { name: 'pdfjs', test: /node_modules[\\/]pdfjs-dist[\\/]/, priority: 50 },
            { name: 'pdflib', test: /node_modules[\\/].*(pdf-lib|pako|fontkit)/, priority: 50 },
            { name: 'ai', test: /node_modules[\\/](@huggingface|onnxruntime)/, priority: 50 },
            { name: 'ocr', test: /node_modules[\\/]tesseract/, priority: 50 },
            { name: 'mammoth', test: /node_modules[\\/]mammoth[\\/]/, priority: 50 },
            { name: 'codemirror', test: /node_modules[\\/](@codemirror|codemirror-lang-latex|@lezer)[\\/]/, priority: 50 },
            { name: 'collab', test: /node_modules[\\/](yjs|y-codemirror\.next|lib0)[\\/]/, priority: 50 },
            { name: 'dnd', test: /node_modules[\\/]@dnd-kit[\\/]/, priority: 50 },
          ],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    testTimeout: 30000,
  },
})
