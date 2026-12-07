/// <reference types="vitest/config" />
import path from 'path';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import pkg from './package.json';

// T-326: base './' ломал веб-деплой — на /project/x/script браузер резолвил
// ./assets/* в /project/x/assets/* → 404 → белый экран после F5.
// './' нужен только для будущего Electron (file://), веб-сборка — '/'.
// Desktop-сборка: `vite build --mode desktop`
export default defineConfig(({ mode }) => ({
  base: mode === 'desktop' ? './' : '/',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version)
  },
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src')
    }
  },
  optimizeDeps: {
    include: ['pouchdb-browser']
  },
  build: {
    outDir: 'dist',
    // Code-splitting: разделение на логические чанки
    rollupOptions: {
      output: {
        manualChunks(id) {
          // Vendor chunk: React и основные библиотеки
          if (id.includes('node_modules/react') || id.includes('node_modules/react-dom') || id.includes('node_modules/react-router-dom')) {
            return 'vendor';
          }
          // Script editor chunk: Tiptap, ProseMirror
          if (id.includes('node_modules/@tiptap') || id.includes('node_modules/prosemirror')) {
            return 'script-editor';
          }
          // Zustand store
          if (id.includes('node_modules/zustand') || id.includes('node_modules/immer')) {
            return 'store';
          }
          // UI библиотеки
          if (id.includes('node_modules/lucide-react')) {
            return 'ui';
          }
          // Preproduction pages
          if (id.includes('/src/pages/Preproduction/')) {
            return 'preproduction';
          }
          // Production и related
          if (id.includes('/src/pages/Production/') || id.includes('/src/pages/Callsheets/') || id.includes('/src/pages/Attendance/')) {
            return 'production';
          }
          // Отчёты и аналитика
          if (id.includes('/src/pages/Reports/') || id.includes('/src/pages/Analytics/')) {
            return 'reports';
          }
          // Кастинг и съёмочная группа
          if (id.includes('/src/pages/Casting/') || id.includes('/src/pages/Crew/')) {
            return 'casting';
          }
          // Schedule и planning
          if (id.includes('/src/pages/Schedule/')) {
            return 'schedule';
          }
          // Utility pages
          if (id.includes('/src/pages/Settings/') || id.includes('/src/pages/Files/') || id.includes('/src/pages/Tags/') || id.includes('/src/pages/Changelog/') || id.includes('/src/pages/Dood/')) {
            return 'utility';
          }
        }
      }
    },
    // Увеличим лимит warning для chunk size (временно, пока не оптимизируем)
    chunkSizeWarningLimit: 600
  },
  test: {
    exclude: ['e2e/**', 'node_modules/**'],
  },
}));