// Writes the file list and a content-based version into sw.js. Run before every publication.
// With --controlla it only checks that sw.js is up to date.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
const dir = new URL('../docs/', import.meta.url);
const files = readdirSync(dir, { recursive: true }).map((f) => f.replaceAll('\\', '/'))
  .filter((f) => /\.\w+$/.test(f) && !f.startsWith('.') && f !== 'sw.js').sort();
const leggi = (f) => f.endsWith('.png') ? readFileSync(new URL(f, dir)) : readFileSync(new URL(f, dir), 'utf8').replaceAll('\r\n', '\n');
const sw = leggi('sw.js');
const h = createHash('sha256').update(sw.replace(/const VERSIONE = .*;\nconst FILE = .*;/, ''));
for (const f of files) h.update(f).update(leggi(f));
const nuovo = sw.replace(/const VERSIONE = .*;\nconst FILE = .*;/, () => `const VERSIONE = '${h.digest('hex').slice(0, 10)}';\nconst FILE = ${JSON.stringify(['./', ...files.filter((f) => f !== 'index.html')])};`);
if (process.argv.includes('--controlla')) { if (nuovo !== sw) { console.error('sw.js non aggiornato: esegui npm run versione'); process.exit(1); } }
else { writeFileSync(new URL('sw.js', dir), nuovo); console.log(/VERSIONE = '(.*)'/.exec(nuovo)[1], files.length, 'file'); }
