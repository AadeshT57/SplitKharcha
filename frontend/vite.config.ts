import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        // Overridden by the Playwright E2E run, which uses its own backend port.
        target: process.env['VITE_API_PROXY_TARGET'] ?? 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
});
