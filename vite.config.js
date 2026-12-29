import { modelChunks } from './scripts/model-chunks.mjs'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [modelChunks()],
  server: { watch: { ignored: ['**/public/thumbs/**', '**/work/**', '**/人体图谱.html'] } },
  base: './',
  build: { chunkSizeWarningLimit: 650 },
})
