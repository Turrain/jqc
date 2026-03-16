import { defineConfig } from 'vite';
import { resolve } from 'path';

export default defineConfig({
  build: {
    lib: {
      entry: resolve(__dirname, 'src/index.ts'),
      name: 'JQC',
      formats: ['es', 'cjs', 'umd'],
      fileName: (format) => `jqc.${format}.js`,
    },
    rollupOptions: {
      external: ['jquery'],
      output: {
        globals: { jquery: 'jQuery' },
      },
    },
    outDir: 'dist',
    sourcemap: true,
    minify: true,
  },
});
