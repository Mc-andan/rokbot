import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  // Relative base works both when the Host serves dist/ at /web/ (and /web/login)
  // and when Electron loads dist/index.html over rokbot-app:// or file://.
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          markdown: ['react-markdown', 'remark-gfm', 'remark-math', 'rehype-katex', 'katex'],
          shiki: ['shiki'],
          virtuoso: ['react-virtuoso'],
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:18081',
      '/local': 'http://127.0.0.1:18081',
      '/connect': 'http://127.0.0.1:18081',
      '/events': 'http://127.0.0.1:18081',
      '/notifications': 'http://127.0.0.1:18081',
      '/web/api': 'http://127.0.0.1:18081',
      '/avatars': 'http://127.0.0.1:18081',
      '/vnc': 'http://127.0.0.1:18081',
    },
  },
});
