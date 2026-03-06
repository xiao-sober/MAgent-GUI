/**
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import { resolve } from 'node:path';

import react from '@vitejs/plugin-react';
import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import tsconfigPaths from 'vite-tsconfig-paths';

import pkg from './package.json';
import { getExternalPkgs } from './scripts/getExternalPkgs';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  main: {
    build: {
      outDir: 'dist/main',
      lib: {
        entry: './src/main/main.ts',
      },
    },
    plugins: [
      tsconfigPaths({ projects: [resolve(__dirname, 'tsconfig.node.json')] }),
      externalizeDepsPlugin({
        include: [...getExternalPkgs()],
      }),
      {
        name: 'native-node-module-path',
        enforce: 'pre',
        resolveId(source) {
          if (source.includes('screencapturepermissions.node')) {
            return {
              id: '@computer-use/mac-screen-capture-permissions/build/Release/screencapturepermissions.node',
              external: true,
            };
          }
          return null;
        },
      },
    ],
  },
  preload: {
    build: {
      outDir: 'dist/preload',
      lib: {
        entry: './src/preload/index.ts',
      },
    },
    plugins: [
      tsconfigPaths({ projects: [resolve(__dirname, 'tsconfig.node.json')] }),
    ],
  },
  renderer: {
    root: resolve(__dirname, '../frontend'),
    server: {
      fs: {
        allow: [resolve(__dirname, '..')],
      },
    },
    build: {
      outDir: 'dist/renderer',
      rollupOptions: {
        input: {
          main: resolve(__dirname, '../frontend/index.html'),
        },
      },
      minify: true,
    },
    css: {
      preprocessorOptions: {
        scss: {
          api: 'modern',
        },
      },
    },
    plugins: [
      react(),
      tsconfigPaths({ projects: [resolve(__dirname, 'tsconfig.web.json')] }),
      tailwindcss(),
    ],
    define: {
      APP_VERSION: JSON.stringify(pkg.version),
    },
    resolve: {
      alias: {
        crypto: resolve(__dirname, '../frontend/src/polyfills/crypto.ts'),
        '@renderer': resolve(__dirname, '../frontend/src'),
        '@main': resolve(__dirname, './src/main'),
        '@resources': resolve(__dirname, './resources'),
      },
    },
  },
});
