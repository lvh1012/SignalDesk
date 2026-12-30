import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'

const root = import.meta.dirname

export default defineConfig({
  main: {
    build: {
      rolldownOptions: {
        input: {
          index: resolve(root, 'src/main/index.ts'),
          // Worker trích xuất nội dung là entry riêng, xuất ra out/main/extract.js.
          extract: resolve(root, 'src/main/workers/extract.ts'),
        },
      },
    },
  },
  preload: {
    build: {
      // Preload chạy trong sandbox nên không require được package: gộp hết vào một file.
      externalizeDeps: false,
      rolldownOptions: {
        input: { index: resolve(root, 'src/preload/index.ts') },
        // Sandbox chỉ nạp CommonJS (research.md R1).
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    plugins: [react()],
  },
})
