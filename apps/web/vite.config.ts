import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  optimizeDeps: {
    include: [
      '@formflow/form-schema-builder',
      '@formflow/form-package-spec',
      '@formflow/shared',
    ],
  },
  build: {
    commonjsOptions: {
      include: [/packages[\\/]/, /node_modules/],
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
});
