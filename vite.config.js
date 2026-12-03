import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      // Los íconos ya entran por globPatterns: si el plugin los agrega otra vez,
      // workbox falla con add-to-cache-list-conflicting-entries y el SW no se instala.
      includeManifestIcons: false,
      manifest: {
        name: 'RIBEIRO — Locaciones',
        short_name: 'Locaciones',
        description: 'Gestión de locaciones y obras',
        theme_color: '#211f1a',
        background_color: '#efe6d2',
        display: 'standalone',
        orientation: 'any',
        start_url: '/',
        icons: [
          {
            src: '/assets/ribeiro-logo.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: '/assets/ribeiro-logo.png',
            sizes: '512x512',
            type: 'image/png',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        runtimeCaching: [],
      },
    }),
  ],
})
