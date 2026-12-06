import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'Driven On Demand Driver',
        short_name: 'Driven On Demand Driver',
        description: 'Jobs for Driven On Demand drivers',
        theme_color: '#c2522d',
        background_color: '#fbf4ea',
        display: 'standalone',
        start_url: '/',
        icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
      },
      workbox: { navigateFallbackDenylist: [/^\/api\//], runtimeCaching: [] },
    }),
  ],
  server: {
    port: 5174,
    strictPort: true,
    proxy: { '/api': { target: 'http://127.0.0.1:4000', ws: true, changeOrigin: true, rewrite: (p) => p.replace(/^\/api/, '') } },
  },
});
