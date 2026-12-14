import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import demoRuns from './scripts/demoRuns';

export default defineConfig({
  plugins: [react(), demoRuns()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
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
