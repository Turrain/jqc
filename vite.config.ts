import { defineConfig } from 'vite';
import { resolve } from 'path';

export default defineConfig({
  root: 'examples',
  resolve: {
    alias: {
      'jqc': resolve(__dirname, 'src/index.ts'),
    },
  },
  server: {
    open: true,
  },
  build: {
    outDir: resolve(__dirname, 'dist-examples'),
  },
});
