import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  root: 'src/webview',
  // Webview assets are served from the extension's dist folder, not the origin root. Relative URLs keep
  // Vite's lazy-chunk CSS preload and font URLs inside it (mermaid diagrams otherwise fail to load).
  base: './',
  build: {
    outDir: path.resolve(__dirname, 'dist/webview'),
    emptyOutDir: true,
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      input: path.resolve(__dirname, 'src/webview/index.html'),
    },
  },
});
