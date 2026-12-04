import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const apiOrigin = env.CONSOLE_API_ORIGIN || 'http://127.0.0.1:8080'
  return {
    plugins: [react()],
    server: { proxy: { '/api/v1': apiOrigin, '/api/public/v1/site': apiOrigin } },
  }
})
