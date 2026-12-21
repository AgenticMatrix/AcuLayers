import { defineConfig } from 'vite'

export default defineConfig({
  server: { watch: { ignored: ['**/public/thumbs/**', '**/work/**', '**/人体图谱.html'] } },
  base: './',
  build: { chunkSizeWarningLimit: 650 },
})
