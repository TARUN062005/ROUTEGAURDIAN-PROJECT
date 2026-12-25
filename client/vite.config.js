import process from 'node:process'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    {
      name: 'local-oauth-host',
      apply: 'serve',
      configureServer(server) {
        // Both local OAuth callbacks use the numeric loopback host.
        // Start the browser session there so its host-only cookies survive.
        server.middlewares.use((req, res, next) => {
          if (req.headers.host !== 'localhost:5173' || req.method !== 'GET' ||
              !req.headers.accept?.includes('text/html')) return next()
          const { pathname, search } = new URL(req.url, 'http://localhost:5173')
          res.writeHead(302, {
            Location: 'http://127.0.0.1:5173' + pathname + search,
            'Cache-Control': 'no-store',
          })
          res.end()
        })
      },
    },
  ],
  server: {
    port: 5173,
    host: '127.0.0.1',
    strictPort: true,
    proxy: {
      '/api': {
        target: process.env.VITE_BACKEND_URL || 'http://localhost:5000',
        changeOrigin: true,
      },
      '/uploads': {
        target: process.env.VITE_BACKEND_URL || 'http://localhost:5000',
        changeOrigin: true,
      },
      '/health': {
        target: process.env.VITE_BACKEND_URL || 'http://localhost:5000',
        changeOrigin: true,
      },
    }
  }
})
