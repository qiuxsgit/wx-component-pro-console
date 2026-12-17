import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  if (mode === 'preview' && !env.CONSOLE_API_ORIGIN) {
    throw new Error('请在 .env.preview.local 设置 CONSOLE_API_ORIGIN')
  }
  const api = env.CONSOLE_API_ORIGIN
    ? { target: env.CONSOLE_API_ORIGIN, changeOrigin: true }
    : 'http://127.0.0.1:8080'
  return {
    plugins: [react()],
    server: { proxy: { '/api/v1': api, '/api/public/v1/site': api } },
  }
})
