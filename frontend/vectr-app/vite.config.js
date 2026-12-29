import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

// Firebase authorizes localhost for OAuth. Normalize browser visits before the SDK loads.
function useLocalhost(server) {
  server.middlewares.use((req, res, next) => {
    const match = /^127\.0\.0\.1(:\d+)?$/.exec(req.headers.host || '')
    if (!match || !req.headers.accept?.includes('text/html') || !req.url.startsWith('/')) {
      return next()
    }
    res.writeHead(302, { Location: 'http://localhost' + (match[1] || '') + req.url })
    res.end()
  })
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    { name: 'firebase-localhost', configureServer: useLocalhost, configurePreviewServer: useLocalhost },
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
  }
})

