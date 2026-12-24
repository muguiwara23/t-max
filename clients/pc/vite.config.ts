import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

// El núcleo (@tmax/core) y las funciones puras de las apps (@shared) se usan tal cual: los mismos identificadores
// de canal y de grupo que la TV y los celulares, así lo que se configura aquí coincide al 100% allá.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@tmax/core': here('../../packages/core/src/index.ts'),
      '@shared': here('../ios/src'),
    },
  },
  clearScreen: false,
  server: { port: 5173, strictPort: true },
  build: { target: 'es2022', outDir: 'dist', emptyOutDir: true },
});
