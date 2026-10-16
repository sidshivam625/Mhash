/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

// The Node server (app/server.js) owns every /api route, including the voice WebSocket. In development Vite proxies to
// it, so the browser only ever talks to one origin, exactly as in production where Node serves the built files.
const API_ORIGIN = process.env.VITE_API_PROXY ?? 'http://127.0.0.1:3000';

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // Never inline assets as data: URIs. The content-security policy only allows same-origin fonts, and Vite would otherwise
  // embed the smaller font files in the CSS, which the browser then refuses.
  build: { assetsInlineLimit: 0 },
  server: {
    port: 5173,
    proxy: { '/api': { target: API_ORIGIN, ws: true, changeOrigin: false } }
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test/setup.ts']
  }
});
