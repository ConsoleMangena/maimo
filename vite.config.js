import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { createAuth } from './auth.mjs';

// `npm run dev` gets the same sign-in routes as production, straight from
// auth.mjs, so the login screen works without a second server.
function localAuth() {
  return {
    name: 'local-auth',
    configureServer(server) {
      const auth = createAuth();
      server.middlewares.use(async (req, res, next) => {
        if (await auth.handle(req, res)) return;
        next();
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  // Third arg '' loads every var, including non-VITE ones, so the key stays
  // server-side instead of being inlined into the client bundle.
  const env = loadEnv(mode, process.cwd(), '');
  const key = env.CAIMEX_API_KEY;

  return {
    plugins: [react(), localAuth()],
    server: {
      proxy: {
        // Same contract as server.mjs: /api/v1/* -> https://api.caimex.ai/v1/*
        '/api/v1': {
          target: 'https://api.caimex.ai',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api/, ''),
          headers: key ? { Authorization: `Bearer ${key}` } : {},
        },
      },
    },
  };
});
