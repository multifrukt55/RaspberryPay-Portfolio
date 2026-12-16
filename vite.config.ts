import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  server: mode === 'phone'
    ? {
        proxy: {
          '/supabase': {
            target: 'http://127.0.0.1:56321',
            changeOrigin: true,
            ws: true,
            rewrite: (path) => path.replace(/^\/supabase/, ''),
          },
        },
      }
    : { host: '127.0.0.1', port: 5273, strictPort: true },
}))
