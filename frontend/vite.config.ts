import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react(), {
    name: 'share-image',
    transformIndexHtml(html) {
      const base = process.env.VITE_PUBLIC_URL;
      return base ? html.replace('content="/harbour.png"', 'content="' + new URL('harbour.png', base).href + '"') : html;
    },
  }],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  test: {
    environment: 'jsdom',
  },
  server: {
    port: 3000,
    proxy: {
      '/api': {
        target: 'http://localhost:8080',
        changeOrigin: true,
      },
    },
  },
});
