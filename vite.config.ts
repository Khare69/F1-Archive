import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    tailwindcss(),
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['robots.txt'],
      includeManifestIcons: false,
      manifest: {
        name: 'F1 // ARCHIVE — The Evolution of Speed',
        short_name: 'F1 Archive',
        description: 'Cinematic Formula 1 Historical Archive, 3D Telemetry & AI Historian (1950–2026)',
        theme_color: '#090B10',
        background_color: '#090B10',
        display: 'standalone',
        orientation: 'any',
        icons: [
          {
            src: '/favicon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable'
          }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,wasm,json}'],
        globIgnores: [
          '**/data/**',
          '**/*.sqlite',
          '**/*.glb',
          '**/models/**',
          '**/draco/**',
          '**/sqlite3-*.wasm',
          '**/sqliteWorker*.js',
          '**/sqlite3-worker1*.js',
          '**/opfs-async-proxy*.js',
          '**/SqlEditorPane*.js',
          '**/three-vendor*.js',
          '**/echarts-vendor*.js'
        ],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.endsWith('/data/index/meta.json'),
            handler: 'NetworkOnly'
          },
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/data/'),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'f1-data-cache',
              expiration: {
                maxEntries: 150,
                maxAgeSeconds: 60 * 60 * 24 * 7 // 7 days
              }
            }
          },
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/draco/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'f1-draco-decoder-v1',
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24 * 30 // 30 days
              }
            }
          },
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/assets/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'f1-hashed-assets-v1',
              expiration: {
                maxEntries: 120,
                maxAgeSeconds: 60 * 60 * 24 * 30 // 30 days
              }
            }
          },
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/models/'),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'f1-archive-3d-assets-v2',
              networkTimeoutSeconds: 4,
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24 * 30 // 30 days
              }
            }
          }
        ]
      }
    })
  ],
  server: {
    port: 5173,
    host: true
  },
  optimizeDeps: {
    exclude: ['@sqlite.org/sqlite-wasm']
  },
  worker: {
    format: 'es'
  },
  build: {
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three') || id.includes('node_modules/@react-three')) {
            return 'three-vendor';
          }
          if (id.includes('node_modules/echarts') || id.includes('node_modules/zrender')) {
            return 'echarts-vendor';
          }
          if (id.includes('node_modules/motion')) {
            return 'motion-vendor';
          }
          if (
            id.includes('node_modules/react') ||
            id.includes('node_modules/react-dom') ||
            id.includes('node_modules/react-router-dom')
          ) {
            return 'react-vendor';
          }
        }
      }
    }
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    include: ['src/**/*.{test,spec}.{ts,tsx}', 'scripts/**/*.{test,spec}.{ts,tsx}'],
    exclude: ['e2e/**', 'node_modules/**', 'dist/**'],
    testTimeout: 20000,
    css: false,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
      include: [
        'src/api/**/*.ts',
        'src/services/**/*.ts',
        'src/lib/**/*.ts',
        'src/hooks/**/*.{ts,tsx}',
        'src/data/dataService.ts',
        'src/features/historian/**/*.ts',
        'src/features/**/comparisonMetrics.ts',
        'src/features/strategy/strategyMath.ts',
        'src/features/telemetry/telemetryMath.ts',
        'src/features/circuits/geometry/circuitRibbonBuilder.ts',
        'src/features/cars/carMaterialMapper.ts',
        'src/features/cars/carEraRegistry.ts',
        'src/utils/webglDisposal.ts',
        'src/components/Layout/Footer.tsx',
        'src/features/notfound/NotFound.tsx',
      ],
      exclude: [
        '**/*.{test,spec}.{ts,tsx}',
        '**/__tests__/**',
        'src/features/historian/types.ts',
        'src/features/historian/sqliteWorker.ts',
      ],
      thresholds: {
        lines: 65,
        functions: 65,
        statements: 65,
        branches: 65,
      },
    },
  }
});
