import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'pwa-192x192.png', 'pwa-512x512.png'],
      manifest: {
        name: 'Ada Scan',
        short_name: 'Ada Scan',
        description: 'Escaneo documental 100% local',
        lang: 'es',
        theme_color: '#0f766e',
        background_color: '#f8fafc',
        display: 'standalone',
        start_url: './',
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-192x192.svg', sizes: '192x192', type: 'image/svg+xml' },
          { src: 'pwa-512x512.svg', sizes: '512x512', type: 'image/svg+xml' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,wasm,traineddata,ttf,pfb,icc,wasm.js}'],
        maximumFileSizeToCacheInBytes: 30 * 1024 * 1024,
        navigateFallback: './index.html',
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.includes('/tessdata/'),
            handler: 'CacheFirst',
            options: { cacheName: 'ada-scan-ocr-models' },
          },
          {
            urlPattern: ({ url }) => /\.(wasm|traineddata|ttf|pfb|icc)$/i.test(url.pathname),
            handler: 'CacheFirst',
            options: { cacheName: 'ada-scan-assets' },
          },
        ],
      },
    }),
  ],
})
