import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0', // Permite conexiones externas
    port: 5173,
    proxy: {
      '/descargas': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
});