import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      'server-only': 'next/dist/compiled/server-only/empty.js',
      '@': fileURLToPath(new URL('.', import.meta.url)),
    },
  },
  esbuild: {
    jsx: 'automatic',
  },
  test: {
    globals: true,
    environment: 'jsdom',
    include: ['src/**/*.{test,spec}.{js,jsx,ts,tsx}', '{app,lib}/**/*.{test,spec}.{ts,tsx}'],
    setupFiles: ['./vitest.setup.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'lcov', 'clover'],
      reportsDirectory: './coverage',
      include: ['{app,components,lib,src}/**/*.{js,jsx,ts,tsx}'],
      exclude: ['**/*.{test,spec}.{js,jsx,ts,tsx}'],
    },
  },
});
