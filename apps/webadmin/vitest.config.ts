import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  // Vite 8 (vitest 4.1) transforms with Oxc instead of esbuild.
  oxc: { jsx: { runtime: 'automatic' } },
  test: {
    globals: true,
    environment: 'happy-dom',
    include: ['src/__tests__/**/*.test.{ts,tsx}'],
    setupFiles: ['./vitest.setup.ts'],
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@rutamigo/config': path.resolve(__dirname, '../../packages/config/src'),
      // The shared UI from source (like config): its dist build would load a second React
      // instance next to the one the tests render with, and Radix dialogs would crash.
      '@rutamigo/ui': path.resolve(__dirname, '../../packages/ui/src/index.ts'),
    },
    dedupe: ['react', 'react-dom'],
  },
});
