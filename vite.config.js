import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  // Third arg '' loads every var, including non-VITE ones, so the key stays
  // server-side instead of being inlined into the client bundle.
  const env = loadEnv(mode, process.cwd(), '');
  const key = env.CAIMEX_API_KEY;

  return {
    plugins: [react()],
    server: {
      proxy: {
        // Same contract as server.mjs: /api/v1/* -> https://api.caimex.ai/v1/*
        '/api': {
          target: 'https://api.caimex.ai',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api/, ''),
          headers: key ? { Authorization: `Bearer ${key}` } : {},
        },
      },
    },
  };
});
