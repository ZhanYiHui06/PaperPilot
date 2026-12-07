import { resolve } from 'path';
import { defineConfig } from 'vitest/config';

// Unit-test config. Mirrors the path aliases declared in tsconfig.web.json,
// tsconfig.node.json and electron.vite.config.ts so test files can import
// application modules exactly like the app does.
export default defineConfig({
  resolve: {
    alias: {
      '@renderer': resolve(__dirname, 'src'),
      '@shared': resolve(__dirname, 'shared'),
      '@main': resolve(__dirname, 'electron'),
      '@db': resolve(__dirname, 'database'),
    },
  },
  test: {
    environment: 'node',
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      '**/out/**',
      '**/.{idea,git,cache,output,temp}/**',
    ],
  },
});
