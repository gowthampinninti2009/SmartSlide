import react from '@vitejs/plugin-react';
import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, '.'),
    },
  },
  test: {
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
      include: [
        'src/lib/api.ts',
        'src/server/app.ts',
        'src/server/cache.ts',
        'src/server/matching.ts',
        'src/server/security.ts',
        'src/server/state-machine.ts',
        'src/server/workflow.ts',
        'src/components/**/*.tsx',
        'src/pages/LandingPage.tsx',
        'src/pages/AuthPage.tsx',
        'src/pages/BrowsePage.tsx',
        'src/pages/ReportFormPage.tsx',
        'src/pages/NotificationsPage.tsx',
        'src/pages/ProfilePage.tsx',
      ],
      thresholds: {
        lines: 90,
        statements: 90,
        functions: 90,
      },
    },
  },
});
