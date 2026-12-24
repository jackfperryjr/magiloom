import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { resolve } from 'path'

// Component tests (React Testing Library in jsdom): `npm run test:ui`. Only
// *.test.tsx files: the pure-logic *.test.ts files are self-running scripts that
// scripts/run-tests.js bundles and runs (`npm run test:tools`).
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@renderer': resolve('src/renderer/src'),
      '@components': resolve('src/renderer/src/components'),
      '@hooks': resolve('src/renderer/src/hooks'),
      '@store': resolve('src/renderer/src/store'),
      '@lib': resolve('src/renderer/src/lib'),
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/renderer/src/**/*.test.tsx', 'src/renderer/src/test/**/*.test.ts'],
    setupFiles: ['src/renderer/src/test/setup.ts'],
    css: false,
    restoreMocks: true,
  },
})
