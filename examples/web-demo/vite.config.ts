import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  json: { stringify: true },
  build: { target: 'es2022', sourcemap: true },
  server: { port: 5174 },
});
