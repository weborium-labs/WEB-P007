import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

/**
 * Vitest shares Vite's React plugin (JSX transform) but runs in jsdom so
 * Testing Library can render components. Mirrors the backend's
 * `vitest run` script — same framework across both packages.
 */
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    // Tests import describe/it/expect from 'vitest' explicitly (no globals),
    // so the app tsconfig needs no `types` entry for the production build.
    globals: false,
  },
});
