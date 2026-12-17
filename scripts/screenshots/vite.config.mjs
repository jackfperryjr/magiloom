import react from '@vitejs/plugin-react'
import { resolve } from 'path'
// Builds the screenshot harness into node_modules/.cache (untracked); the renderer's
// public dir comes along so the app icon and art resolve.
export default {
  root: import.meta.dirname,
  base: './',
  publicDir: resolve(import.meta.dirname, '../../src/renderer/public'),
  plugins: [react()],
  build: { outDir: resolve(import.meta.dirname, '../../node_modules/.cache/screenshots'), emptyOutDir: true },
  logLevel: 'error',
}
