import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  // Where the dev server forwards /api. Change this if the API runs on
  // another port or machine; it has no effect on a production build.
  const apiTarget = env.VITE_DEV_API_TARGET || 'http://localhost:4000';

  return {
    plugins: [react()],
    server: {
      port: Number(env.VITE_PORT || 5173),
      proxy: {
        // Keeps the browser on one origin in dev, so no CORS dance.
        '/api': { target: apiTarget, changeOrigin: true },
      },
    },
    preview: {
      port: Number(env.VITE_PREVIEW_PORT || 4173),
      proxy: {
        '/api': { target: apiTarget, changeOrigin: true },
      },
    },
  };
});
