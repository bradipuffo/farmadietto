import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as R from '../docs/js/regole.js';
const c = (o) => ({ id: 'c', etichetta: '', scadenza: '', quantita: '', aperta: '', validita: null, ...o });
const st = (o, oggi, soglia = 60) => R.statoConfezione(c(o), soglia, oggi);

test('solo mese/anno: valido fino all\'ultimo giorno del mese', () => {
  assert.equal(R.finoAl('2028-02'), '2028-02-29');
  assert.equal(R.finoAl('2027-02'), '2027-02-28');
  assert.equal(st({ scadenza: '2027-04' }, '2027-04-30').stato, 'scadenza');
  assert.equal(st({ scadenza: '2027-04' }, '2027-05-01').stato, 'scaduto');
  assert.equal(st({ scadenza: '2027-04-10' }, '2027-04-11').stato, 'scaduto');
});
test('soglia: 60 giorni compresi, modificabile', () => {
  assert.equal(st({ scadenza: '2027-03-02' }, '2027-01-01').stato, 'scadenza');
  assert.equal(st({ scadenza: '2027-03-03' }, '2027-01-01').stato, 'valido');
  assert.equal(st({ scadenza: '2027-03-03' }, '2027-01-01', 90).stato, 'scadenza');
});
test('dopo l\'apertura vale la data più vicina', () => {
  const v = { n: 1, unita: 'mesi' };
  assert.deepEqual(st({ scadenza: '2030-01', aperta: '2027-01-31', validita: v }, '2027-02-28'), { stato: 'scadenza', data: '2027-02-28', giorni: 0, perApertura: true });
  assert.equal(st({ scadenza: '2027-02-10', aperta: '2027-01-31', validita: v }, '2027-02-01').data, '2027-02-10');
  assert.equal(R.termineApertura('2027-01-01', { n: 8, unita: 'settimane' }), '2027-02-26');
  assert.equal(R.termineApertura('2027-12-31', { n: 2, unita: 'mesi' }), '2028-02-29');
  assert.equal(R.termineApertura('2027-03-27', { n: 3, unita: 'giorni' }), '2027-03-30');
  assert.equal(st({ aperta: '2027-01-01', validita: v }, '2027-03-01').stato, 'scaduto');
  assert.equal(st({ validita: v }, '2027-03-01').stato, 'senzadata');
});
test('ricerca senza accenti e maiuscole, filtri e scadenze in ordine', () => {
  const base = { tipo: 'farmaco', uso: '', note: '', categorie: [], daVerificare: false };
  const voci = [
    { ...base, nome: 'Provasol', uso: 'Attività di PROVA', confezioni: [c({ scadenza: '2020-01' }), c({ scadenza: '2030-01' })] },
    { ...base, nome: 'Alfa', note: 'perché no', tipo: 'integratore', categorie: ['gola'], confezioni: [] },
    { ...base, nome: 'Beta', confezioni: [c({ scadenza: '2019-01' })] }];
  const f = (x) => R.filtra(voci, x, 60, '2027-01-01').map((v) => v.nome);
  assert.deepEqual(f({ testo: 'attivita prova' }), ['Provasol']);
  assert.deepEqual(f({ testo: 'PERCHE' }), ['Alfa']);
  assert.deepEqual(f({ stato: 'scaduto' }), ['Beta', 'Provasol']);
  assert.deepEqual(f({ stato: 'valido' }), ['Provasol']);
  assert.deepEqual(f({ stato: 'noncasa', categoria: 'gola', tipo: 'integratore' }), ['Alfa']);
  assert.deepEqual(R.elencoScadenze(voci, 60, '2027-01-01').map((x) => x.voce.nome), ['Beta', 'Provasol']);
  assert.equal(R.tutteScadute(voci[0], '2027-01-01'), false);
  assert.equal(R.tutteScadute(voci[2], '2027-01-01'), true);
});
test('promemoria del backup dopo 30 giorni', () => {
  const ora = Date.parse('2027-02-01T00:00:00Z');
  assert.equal(R.backupInRitardo('2027-01-02T00:00:00Z', ora), false);
  assert.equal(R.backupInRitardo('2027-01-01T00:00:00Z', ora), true);
  assert.equal(R.backupInRitardo(undefined, ora), false);
});
test('file della versione 1 pubblicata: si apre ancora, senza perdite', () => {
  const t = readFileSync(new URL('./fixtures/formato-1.json', import.meta.url), 'utf8');
  const j = JSON.parse(t), l = R.leggiFile(t);
  assert.deepEqual(l.voci, j.voci); assert.deepEqual(l.foto, j.foto);
  assert.deepEqual(R.leggiFile(R.creaFile(l.voci, l.foto, l.creato)), l);
});
test('file non validi rifiutati', () => {
  const t = JSON.parse(readFileSync(new URL('./fixtures/formato-1.json', import.meta.url), 'utf8'));
  const rotto = (f) => { const x = structuredClone(t); f(x); return JSON.stringify(x); };
  for (const x of ['', 'ciao', '[]', '{"voci":[]}', rotto((j) => { j.formato = 99; }), rotto((j) => { j.voci[0].nome = ' '; }),
    rotto((j) => { j.voci[0].confezioni[0].scadenza = '2027-13'; }), rotto((j) => { j.foto[0].dati = 'javascript:alert(1)'; }),
    rotto((j) => { j.foto = []; }), rotto((j) => { j.voci[1].id = j.voci[0].id; }), rotto((j) => { j.creato = 'x'; }),
    rotto((j) => { j.voci[0].confezioni[0] = null; })]) assert.throws(() => R.leggiFile(x), R.FileNonValido);
});
