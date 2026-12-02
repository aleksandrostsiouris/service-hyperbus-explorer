import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const shared = resolve(__dirname, 'src/shared')

export default defineConfig({
  main: { resolve: { alias: { '@shared': shared } } },
  preload: {
    resolve: { alias: { '@shared': shared } },
    // sandboxed preload scripts must be CommonJS
    build: { rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } } }
  },
  renderer: {
    resolve: {
      alias: { '@renderer': resolve(__dirname, 'src/renderer'), '@shared': shared }
    },
    plugins: [react(), tailwindcss()]
  }
})
