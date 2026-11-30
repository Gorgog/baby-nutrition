import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';
import { loadEnv } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(({ command, mode }) => {
  // Прод-сборка без конфига Firebase ходила бы в эмуляторы на localhost (ревью L4) — остановить сборку.
  // Локальная проверка сборки — с VITE_USE_EMULATORS=1; прод — с app/.env.production (образец app/.env.example).
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  if (command === 'build' && env.VITE_USE_EMULATORS !== '1' && !env.VITE_FIREBASE_PROJECT_ID) {
    throw new Error('Нет VITE_FIREBASE_PROJECT_ID: заполните app/.env.production или соберите с VITE_USE_EMULATORS=1');
  }
  return {
    plugins: [
      vue(),
      VitePWA({
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.ts',
        registerType: 'autoUpdate',
        injectRegister: false,
        manifest: {
          name: 'Кормления малыша',
          short_name: 'Кормления',
          description: 'Кормления, лекарства и подгузники — общий дневник семьи',
          lang: 'ru',
          start_url: '/',
          scope: '/',
          display: 'standalone',
          background_color: '#F2F5EF',
          theme_color: '#2B7458',
          icons: [
            { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
            { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
          ]
        },
        injectManifest: {
          globPatterns: ['**/*.{js,css,html,svg,png,woff2}']
        },
        devOptions: { enabled: false }
      })
    ],
    test: {
      include: ['src/**/*.test.ts'],
      environment: 'node'
    }
  };
});
