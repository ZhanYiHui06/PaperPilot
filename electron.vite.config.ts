import { resolve } from 'path';
import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    resolve: {
      alias: {
        '@main': resolve('electron'),
        '@db': resolve('database'),
        '@shared': resolve('shared'),
      },
    },
    build: {
      outDir: 'out/main',
      rollupOptions: {
        input: {
          index: resolve('electron/index.ts'),
          // The MCP server agents start over stdio (see mcp/index.ts). The MCP SDK
          // and zod are devDependencies, so they are bundled into it, not shipped whole.
          mcp: resolve('mcp/index.ts'),
        },
      },
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      outDir: 'out/preload',
      rollupOptions: {
        input: {
          index: resolve('electron/preload.ts'),
        },
      },
    },
  },
  renderer: {
    root: 'src',
    resolve: {
      alias: {
        '@renderer': resolve('src'),
        '@shared': resolve('shared'),
      },
    },
    build: {
      outDir: 'out/renderer',
      // electron-vite leaves every target unminified by default. The renderer
      // is the one bundle big enough to matter (React, Base UI, CodeMirror),
      // so minify it; main/preload stay readable for stack traces.
      minify: 'esbuild',
      rollupOptions: {
        input: {
          index: resolve('src/index.html'),
        },
      },
    },
    plugins: [react(), tailwindcss()],
    server: {
      port: 5173,
    },
  },
});
