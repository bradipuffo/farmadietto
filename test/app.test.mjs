// End-to-end checks in a real browser. Needs Playwright (see README).
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import * as R from '../docs/js/regole.js';
const { chromium, devices } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? 'playwright');
const docs = new URL('../docs/', import.meta.url), tmp = mkdtempSync(join(tmpdir(), 'farm-'));
const fixture = new URL('./fixtures/formato-1.json', import.meta.url);
const TIPI = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', webmanifest: 'application/manifest+json' };
let v2 = false, server;
const avvia = (porta = 0) => new Promise((ok) => {
  server = http.createServer((q, r) => {
    const f = new URL(q.url, 'http://x').pathname.replace('/casa/', '') || 'index.html';
    try {
      let b = readFileSync(new URL(f, docs));
      if (v2 && f === 'sw.js') b = b.toString().replace(/VERSIONE = '.*'/, "VERSIONE = 'due'");
      if (v2 && f === 'stile.css') b = `${b}\n:root{--due:1}`;
      r.writeHead(200, { 'content-type': TIPI[f.split('.').pop()], 'cache-control': 'max-age=600' }).end(b);
    } catch { r.writeHead(404).end(); }
  }).listen(porta, '127.0.0.1', () => ok(server.address().port));
});
const ferma = () => new Promise((ok) => { server.closeAllConnections(); server.close(ok); });
const porta = await avvia();
const url = `http://127.0.0.1:${porta}/casa/`;
const browser = await chromium.launch();
test.after(async () => { await browser.close(); await ferma(); });

async function apri(dev = 'Pixel 7', extra = {}) {
  const cx = await browser.newContext({ ...devices[dev], defaultBrowserType: undefined, locale: 'it-IT', acceptDownloads: true, ...extra });
  const p = await cx.newPage();
  p.errori = [];
  p.on('pageerror', (e) => p.errori.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') p.errori.push(m.text()); });
  p.setDefaultTimeout(8000);
  await p.goto(url);
  return p;
}
const b = (p, n, o = {}) => p.getByRole('button', { name: n, ...o });
const carica = async (p, nome, file) => { const w = p.waitForEvent('filechooser'); await b(p, nome).click(); await (await w).setFiles(file); };
const conDati = async (dev, extra) => { const p = await apri(dev, extra); await carica(p, /Carica un file/, fixture.pathname.replace(/^\/(\w:)/, '$1').replaceAll('%20', ' ')); await b(p, 'Carica', { exact: true }).click(); await p.locator('.riga').first().waitFor(); return p; };
const scarica = async (p, nome) => { await b(p, nome).click(); const w = p.waitForEvent('download'); await b(p, 'Salva file').click(); const f = join(tmp, `${Math.random()}.txt`); await (await w).saveAs(f); return f; };
const dati = (p) => p.evaluate(async () => { const A = await import('./js/archivio.js'); return { ...(await A.leggiTutto()), imp: await A.leggiImpostazioni() }; });
const pulito = (p) => assert.deepEqual(p.errori, []);

test('primo avvio, aggiunta, modifica, eliminazione e annullamento', async () => {
  const p = await apri();
  assert.equal(await p.locator('.scelte button').count(), 3);
  await b(p, /Inizia da zero/).click();
  await p.getByRole('link', { name: 'Aggiungi' }).click();
  await b(p, 'Salva', { exact: true }).click();
  await p.getByText('Per salvare serve almeno il nome.').waitFor();
  await b(p, 'Ho capito').click();
  await p.getByLabel('Nome (obbligatorio)').fill('Tèstol');
  await b(p, 'Salva', { exact: true }).click();
  await b(p, 'Salva senza data').click();
  await p.getByRole('heading', { name: 'Tèstol' }).waitFor();
  await p.getByText('Verifica sempre il foglietto').waitFor();
  await b(p, 'Modifica').click();
  await p.getByLabel('Per che cosa').fill('Prova <b>x</b>');
  await p.getByLabel('Senza data').uncheck();
  await p.getByLabel('Mese di scadenza').selectOption('02');
  await p.getByLabel('Anno di scadenza').fill('20');
  await b(p, 'Salva', { exact: true }).click();
  await p.getByText('SCADUTO', { exact: true }).waitFor();
  await p.getByText('Prova <b>x</b>').waitFor();
  // unsaved changes are protected
  await b(p, 'Modifica').click();
  await p.getByLabel('Note').fill('bozza');
  await p.goBack();
  await b(p, 'Annulla').last().click();
  assert.equal(await p.getByLabel('Note').inputValue(), 'bozza');
  await p.goBack();
  await b(p, 'Esci senza salvare').click();
  await b(p, 'Elimina').click();
  await b(p, 'Elimina scheda').click();
  await p.getByText('L\'armadietto è vuoto').waitFor();
  await b(p, 'Annulla').click();
  await p.getByRole('link', { name: /Tèstol/ }).waitFor();
  // duplicate name adds a package to the existing entry
  await p.getByRole('link', { name: 'Aggiungi' }).click();
  await p.getByLabel('Nome (obbligatorio)').fill('TESTOL');
  await p.getByLabel('Mese di scadenza').selectOption('05');
  await p.getByLabel('Anno di scadenza').fill('2090');
  await p.getByText('"Tèstol" esiste già.').waitFor();
  await b(p, 'Salva', { exact: true }).click();
  await b(p, 'Aggiungi confezione a quella voce').click();
  await p.getByRole('heading', { name: 'Tèstol' }).waitFor();
  const d = await dati(p);
  assert.equal(d.voci.length, 1);
  assert.deepEqual(d.voci[0].confezioni.map((c) => c.scadenza), ['2020-02', '2090-05']);
  assert.equal(await p.getByText('SCADUTO', { exact: true }).count(), 0);
  pulito(p);
});

test('foto ridotta, vista e rimossa', async () => {
  const p = await conDati();
  const grande = await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 4000; c.height = 3000; c.getContext('2d').fillRect(0, 0, 99, 99); return c.toDataURL('image/png').split(',')[1]; });
  await p.getByRole('link', { name: /Fintovit/ }).click();
  await b(p, 'Modifica').click();
  const w = p.waitForEvent('filechooser');
  await b(p, 'Dalla galleria').click();
  await (await w).setFiles({ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from(grande, 'base64') });
  await p.getByAltText('Foto').waitFor();
  await b(p, 'Salva', { exact: true }).click();
  await b(p, /Ingrandisci/).click();
  assert.deepEqual(await p.getByAltText('Foto ingrandita').evaluate((i) => [i.naturalWidth, i.naturalHeight]), [1600, 1200]);
  await b(p, 'Chiudi').click();
  assert.equal((await dati(p)).foto.length, 2);
  await b(p, 'Modifica').click();
  await b(p, 'Togli', { exact: true }).click();
  await b(p, 'Salva', { exact: true }).click();
  await p.getByText('Salvato').waitFor();
  assert.equal((await dati(p)).foto.length, 1);
  pulito(p);
});

test('ricerca, filtri, Scadenze, Buttata, Ricomprata, non in casa', async () => {
  const p = await conDati();
  await p.getByRole('searchbox').fill('ATTIVITA');
  assert.equal(await p.locator('.riga').count(), 1);
  await p.getByRole('searchbox').fill('');
  await p.getByLabel('Stato', { exact: true }).selectOption('noncasa');
  assert.match(await p.locator('.riga').innerText(), /Fintovit/);
  await p.getByRole('link', { name: /Scadenze \(1\)/ }).click();
  await b(p, 'Buttata').click();
  await p.getByText('Niente di scaduto').waitFor();
  await b(p, 'Annulla').click();
  await b(p, 'Buttata').waitFor();
  assert.deepEqual((await dati(p)).voci.find((v) => v.id === 'v1').confezioni.map((c) => c.id), ['c1', 'c2']);
  await b(p, 'Ricomprata').click();
  await b(p, 'Salva', { exact: true }).click();
  await p.getByText('Indica la scadenza').waitFor();
  await p.getByLabel('Mese di scadenza').selectOption('07');
  await p.getByLabel('Anno di scadenza').fill('2091');
  await b(p, 'Salva', { exact: true }).click();
  await p.getByText('Niente di scaduto').waitFor();
  assert.deepEqual((await dati(p)).voci.find((v) => v.id === 'v1').confezioni.map((c) => c.scadenza), ['2035-05-10', '2091-07']);
  await p.goto(`${url}#/voce/v1`);
  await b(p, 'Buttata').first().click();
  await b(p, 'Buttata').first().click();
  await p.getByText('Non in casa').waitFor();
  await p.getByText('Voce inventata').waitFor();
  pulito(p);
});

test('backup e ripristino completo, file rovinato, promemoria', async () => {
  const p = await conDati();
  await p.goto(`${url}#/voce/v1`);
  await b(p, 'Buttata').first().click();
  await p.getByRole('link', { name: 'Impostazioni' }).click();
  const prima = await dati(p);
  assert.ok(prima.imp.modificheDa);
  const f = await scarica(p, 'Fai il backup');
  await b(p, 'Sì, è salvato').click();
  await p.getByText('Backup registrato').waitFor();
  assert.equal((await dati(p)).imp.modificheDa, undefined);
  assert.deepEqual(R.leggiFile(readFileSync(f, 'utf8')).voci, prima.voci);
  // restore on an empty phone
  const q = await apri();
  await carica(q, /Carica un file/, f);
  await q.getByText('2 voci, 1 confezione, 1 foto').waitFor();
  await b(q, 'Carica', { exact: true }).click();
  await q.locator('.riga').first().waitFor();
  const dopo = await dati(q);
  assert.deepEqual([dopo.voci, dopo.foto], [prima.voci, prima.foto]);
  // damaged file: data untouched
  const rotto = join(tmp, 'rotto.txt');
  writeFileSync(rotto, readFileSync(f, 'utf8').slice(0, -40));
  await q.getByRole('link', { name: 'Impostazioni' }).click();
  await carica(q, 'Ripristina da un file', rotto);
  await q.getByText(/danneggiato/).waitFor();
  await b(q, 'Ho capito').click();
  assert.deepEqual((await dati(q)).voci, prima.voci);
  // reminder after 30 days
  await q.goto(`${url}#/voce/v1`);
  await b(q, 'Buttata').first().click();
  await q.clock.setFixedTime(new Date(Date.now() + 29 * 864e5));
  await q.getByRole('link', { name: 'Elenco' }).click();
  assert.equal(await q.getByText('modifiche senza backup').count(), 0);
  await q.clock.setFixedTime(new Date(Date.now() + 31 * 864e5));
  await q.reload();
  await q.getByText('modifiche senza backup').waitFor();
  pulito(p); pulito(q);
});

test('dal telefono principale a quello in consultazione', async () => {
  const p = await conDati();
  await p.getByRole('link', { name: 'Impostazioni' }).click();
  const vecchio = await scarica(p, 'Invia elenco aggiornato');
  await p.goto(`${url}#/voce/v1`);
  await b(p, 'Buttata').first().click();
  await p.getByRole('link', { name: 'Impostazioni' }).click();
  const nuovo = await scarica(p, 'Invia elenco aggiornato');
  assert.ok((await dati(p)).imp.modificheDa, 'inviare l\'elenco non vale come backup');
  const q = await apri('iPhone 13');
  await b(q, /Consulta l'elenco/).click();
  await carica(q, 'Aggiorna elenco', nuovo);
  await b(q, 'Carica', { exact: true }).click();
  await q.getByText(/Elenco aggiornato al \d\d\/\d\d\/\d{4}/).waitFor();
  assert.equal(await q.getByRole('link', { name: 'Aggiungi' }).count(), 0);
  const prima = await dati(q);
  await carica(q, 'Aggiorna elenco', vecchio);
  await q.getByText(/più vecchio dei dati presenti/).waitFor();
  await b(q, 'Annulla').click();
  assert.deepEqual(await dati(q), prima);
  await q.locator('.riga').last().click();
  await q.getByRole('heading', { name: 'Provasol' }).waitFor();
  assert.equal(await b(q, /Modifica|Elimina|Buttata|Ricomprata|Aggiungi/).count(), 0);
  // read-only is enforced by the storage layer too
  const e = await q.evaluate(async () => { const A = await import('./js/archivio.js'); const r = []; for (const f of [() => A.eliminaVoce('v1'), () => A.salvaVoce({ id: 'z', foto: [] }), () => A.togliConfezione('v1', 'c2'), () => A.aggiungiConfezioni('v1', [])]) await f().then(() => r.push('scritto'), (x) => r.push(x.constructor.name)); return r; });
  assert.deepEqual(e, Array(4).fill('SolaLettura'));
  await q.goto(`${url}#/modifica/v1`);
  await q.getByText('non si può modificare').waitFor();
  assert.deepEqual(await dati(q), prima);
  // switching mode asks first
  await q.goto(`${url}#/impostazioni`);
  await q.getByLabel(/Principale/).click();
  await b(q, 'Annulla').click();
  assert.equal((await dati(q)).imp.modalita, 'consultazione');
  await q.getByLabel(/Principale/).click();
  await b(q, 'Passa a Principale').click();
  await q.getByRole('link', { name: 'Aggiungi' }).waitFor();
  pulito(p); pulito(q);
});

test('soglia, stampa e larghezza dello schermo', async () => {
  const p = await conDati('Pixel 7', { viewport: { width: 340, height: 700 } });
  for (const x of ['', 'voce/v1', 'modifica/v1', 'nuova', 'scadenze', 'impostazioni']) {
    await p.goto(`${url}#/${x}`);
    await p.waitForTimeout(80);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `scorrimento laterale in ${x}`);
  }
  await p.getByLabel('Giorni di preavviso').fill('999');
  await b(p, 'Salva', { exact: true }).click();
  await p.getByText('Soglia salvata').waitFor();
  assert.equal((await dati(p)).imp.soglia, 999);
  await p.evaluate(() => { window.print = () => { window.stampato = 1; }; });
  await b(p, 'Stampa l\'elenco').click();
  assert.equal(await p.evaluate(() => window.stampato), 1);
  const attese = (await dati(p)).voci;
  assert.equal(await p.locator('#stampa tbody tr').count(), attese.length);
  assert.equal(await p.locator('#stampa thead').first().locator('th').count(), 7);
  const carta = (await p.locator('#stampa').textContent()).replace(/\s+/g, ' ');
  for (const v of attese) for (const k of ['nome', 'uso', 'perChi', 'quanto', 'quando', 'come', 'note', 'motivo']) assert.ok(carta.includes((v[k] ?? '').replace(/\s+/g, ' ').trim()), `manca ${k} di ${v.nome}`);
  pulito(p);
});

test('uso senza connessione e aggiornamento senza perdita di dati', async () => {
  const p = await conDati();
  await p.evaluate(async () => { await caches.open('altro-progetto'); await navigator.serviceWorker.ready; });
  const prima = await dati(p);
  await ferma();
  await p.reload();
  assert.equal(await p.locator('.riga').count(), 2);
  await p.goto(`${url}#/voce/v1`);
  await b(p, 'Buttata').first().click();
  await b(p, 'Annulla').click();
  await p.goto(`${url}#/scadenze`);
  await b(p, 'Buttata').waitFor();
  v2 = true;
  await avvia(porta);
  await p.reload();
  await b(p, 'Aggiorna', { exact: true }).click();
  await p.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue('--due').trim() === '1');
  await b(p, 'Buttata').waitFor();
  const dopo = await dati(p);
  assert.deepEqual(dopo.voci.map((v) => ({ ...v, modificato: 0 })), prima.voci.map((v) => ({ ...v, modificato: 0 })));
  assert.deepEqual(dopo.foto, prima.foto);
  const c = await p.evaluate(() => caches.keys());
  assert.deepEqual(c.sort(), ['altro-progetto', 'farmadietto-due']);
  v2 = false;
});
