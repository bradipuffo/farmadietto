// Draws the icons. Needs Playwright: PLAYWRIGHT=path/to/node_modules/playwright node strumenti/icone.mjs
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? 'playwright');
const svg = (raggio, k) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="100%" height="100%"><rect width="512" height="512" rx="${raggio}" fill="#0b6b57"/><g transform="translate(256 256) scale(${k}) translate(-256 -256)"><rect x="96" y="76" width="320" height="360" rx="36" fill="#fff"/><path d="M96 262h320" stroke="#0b6b57" stroke-width="16"/><path d="M236 116h40v36h36v40h-36v36h-40v-36h-36v-40h36z" fill="#0b6b57"/><rect x="140" y="306" width="62" height="98" rx="10" fill="#f2a33a"/><g transform="rotate(-35 310 356)"><rect x="244" y="330" width="132" height="52" rx="26" fill="#0b6b57"/><path d="M310 330h40a26 26 0 0 1 0 52h-40z" fill="#8fdcc8"/></g></g></svg>`;
const b = await chromium.launch();
for (const [nome, lato, raggio, k] of [['icona-192', 192, 110, 1], ['icona-512', 512, 110, 1], ['icona-180', 180, 0, 0.92], ['icona-piena-512', 512, 0, 0.78]]) {
  const p = await b.newPage({ viewport: { width: lato, height: lato } });
  await p.setContent(`<style>body{margin:0}svg{display:block}</style>${svg(raggio, k)}`);
  await p.screenshot({ path: fileURLToPath(new URL(`../docs/icone/${nome}.png`, import.meta.url)), omitBackground: true });
}
await b.close();
