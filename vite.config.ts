import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue()],
  build: {
    rollupOptions: {
      output: {
        // 引擎依赖按库缓存，界面或场景改动无需重新下载物理和渲染运行库。
        manualChunks: {
          physics: ['@dimforge/rapier3d-compat'],
          rendering: ['three'],
        },
      },
    },
  },
  server: {
    port: 5173,
    host: true,
  },
  optimizeDeps: {
    exclude: ['@dimforge/rapier3d-compat'],
  },
});
