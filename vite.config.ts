import { defineConfig, type Plugin } from 'vite';

/** solo 배포본을 파일 하나로 묶는다. 어디에 올려도 그대로 열린다. */
const single = (): Plugin => ({
  name: 'single-file', enforce: 'post',
  transformIndexHtml: (html) => html.replace('<!--head-->', '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cinzel:wght@500;700&family=Nanum+Myeongjo:wght@400;800&display=swap">'),
  generateBundle(_o, bundle) {
    const html = bundle['index.html'];
    if (html?.type !== 'asset') return;
    let page = String(html.source);
    for (const [name, file] of Object.entries(bundle)) {
      const at = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (file.type === 'chunk') page = page.replace(new RegExp(`<script[^>]*${at}[^>]*></script>`), '').replace('</body>', () => `<script type="module">${file.code.replace(/<\/script/g, '<\\/script')}</script>\n</body>`);
      else if (name.endsWith('.css')) page = page.replace(new RegExp(`<link[^>]*${at}[^>]*>`), () => `<style>${String(file.source)}</style>`);
      if (name !== 'index.html') delete bundle[name];
    }
    html.source = page;
  },
});

/** solo: 서버 없이 AI 대전만 되는 배포본 */
export default defineConfig(({ mode }) => ({
  root: 'src/client',
  publicDir: false,
  base: './',
  define: { __SOLO__: JSON.stringify(mode === 'solo') },
  plugins: mode === 'solo' ? [single()] : [],
  build: { outDir: mode === 'solo' ? '../../dist-solo' : '../../dist', emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 1500 },
  server: { port: 5173, proxy: { '/ws': { target: 'ws://localhost:8787', ws: true } } },
}));
