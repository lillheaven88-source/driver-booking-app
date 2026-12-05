import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'api',
          environment: 'node',
          include: ['packages/shared/test/**/*.test.ts', 'apps/api/test/**/*.test.ts'],
          pool: 'forks',
        },
      },
      {
        plugins: [react()],
        test: {
          name: 'web',
          environment: 'jsdom',
          include: ['packages/web-kit/test/**/*.test.{ts,tsx}', 'apps/{customer,driver,admin}/test/**/*.test.{ts,tsx}'],
          setupFiles: ['packages/web-kit/test/setup.ts'],
        },
      },
    ],
  },
});
