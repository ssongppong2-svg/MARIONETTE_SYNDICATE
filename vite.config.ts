import { defineConfig } from 'vite';

/** solo: 서버 없이 AI 대전만 되는 배포본. 상대 경로로 묶어 어디에 올려도 열린다. */
export default defineConfig(({ mode }) => ({
  root: 'src/client',
  publicDir: false,
  base: './',
  define: { __SOLO__: JSON.stringify(mode === 'solo') },
  build: { outDir: mode === 'solo' ? '../../dist-solo' : '../../dist', emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 1500 },
  server: { port: 5173, proxy: { '/ws': { target: 'ws://localhost:8787', ws: true } } },
}));
