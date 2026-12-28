// IndexedDB storage. The read-only check for "consultazione" lives here, inside the same transaction as the write.
// Name is app-specific: other pages on the same github.io address share the same origin.
const NOME_DB = 'farmadietto';
// One step per version, only ever appended. Never delete or rewrite a published step.
const MIGRAZIONI = [
  (db) => {
    db.createObjectStore('voci', { keyPath: 'id' });
    db.createObjectStore('foto', { keyPath: 'id' });
    db.createObjectStore('impostazioni');
  },
];
export class SolaLettura extends Error { constructor() { super('Questo telefono è in modalità Consultazione: non può modificare l\'elenco.'); } }

let aperto;
export function apri() {
  return aperto ??= new Promise((ok, ko) => {
    const r = indexedDB.open(NOME_DB, MIGRAZIONI.length);
    r.onupgradeneeded = (e) => { for (let i = e.oldVersion; i < MIGRAZIONI.length; i++) MIGRAZIONI[i](r.result, r.transaction); };
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); aperto = undefined; }; ok(r.result); };
    r.onerror = () => { aperto = undefined; ko(r.error); };
  });
}
const req = (r) => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });

async function tx(modo, fn) {
  const t = (await apri()).transaction(['voci', 'foto', 'impostazioni'], modo);
  const s = { voci: t.objectStore('voci'), foto: t.objectStore('foto'), imp: t.objectStore('impostazioni') };
  const fine = new Promise((ok, ko) => { t.oncomplete = ok; t.onabort = () => ko(t.error ?? new Error('Salvataggio annullato')); });
  fine.catch(() => {});
  let out;
  try { out = await fn(s); } catch (e) { try { t.abort(); } catch { /* already finished */ } throw e; }
  await fine;
  return out;
}
/** Write allowed only on the main phone; also records since when there are changes without a backup. */
const modifica = (fn) => tx('readwrite', async (s) => {
  if (await req(s.imp.get('modalita')) !== 'principale') throw new SolaLettura();
  const out = await fn(s);
  if (!await req(s.imp.get('modificheDa'))) s.imp.put(new Date().toISOString(), 'modificheDa');
  return out;
});

export const leggiImpostazioni = () => tx('readonly', async ({ imp }) => {
  const [k, v] = await Promise.all([req(imp.getAllKeys()), req(imp.getAll())]);
  return Object.fromEntries(k.map((x, i) => [x, v[i]]));
});
export const scriviImpostazione = (chiave, valore) => tx('readwrite', async ({ imp }) => { imp.put(valore, chiave); });
export const leggiVoci = () => tx('readonly', ({ voci }) => req(voci.getAll()));
export const leggiFoto = (ids) => tx('readonly', async ({ foto }) => (await Promise.all(ids.map((i) => req(foto.get(i))))).filter(Boolean));
export const leggiTutto = () => tx('readonly', async ({ voci, foto }) => {
  const [v, f] = await Promise.all([req(voci.getAll()), req(foto.getAll())]);
  return { voci: v, foto: f };
});

/** Saves an entry, adds its new photos and drops the ones no longer used. */
export const salvaVoce = (voce, fotoNuove = []) => modifica(async ({ voci, foto }) => {
  const prima = await req(voci.get(voce.id));
  for (const f of fotoNuove) foto.put(f);
  for (const f of prima?.foto ?? []) if (!voce.foto.includes(f)) foto.delete(f);
  const v = { ...voce, modificato: new Date().toISOString() };
  voci.put(v);
  return v;
});
/** Deletes an entry and returns what is needed to undo. */
export const eliminaVoce = (id) => modifica(async ({ voci, foto }) => {
  const voce = await req(voci.get(id));
  if (!voce) return null;
  const f = (await Promise.all(voce.foto.map((x) => req(foto.get(x))))).filter(Boolean);
  voci.delete(id);
  for (const x of voce.foto) foto.delete(x);
  return { voce, foto: f };
});
export const ripristinaVoce = ({ voce, foto: f }) => modifica(async ({ voci, foto }) => { for (const x of f) foto.put(x); voci.put(voce); });

const semplice = ({ etichetta, quantita, validita }) => ({ etichetta, quantita, validita });
/** Removes a package; the entry stays, and remembers the last package's label and validity. */
export const togliConfezione = (voceId, confId) => modifica(async ({ voci }) => {
  const v = await req(voci.get(voceId));
  const i = v ? v.confezioni.findIndex((c) => c.id === confId) : -1;
  if (i < 0) return null;
  const [conf] = v.confezioni.splice(i, 1);
  if (!v.confezioni.length) v.ultimaConfezione = semplice(conf);
  voci.put({ ...v, modificato: new Date().toISOString() });
  return { voceId, conf, indice: i };
});
export const rimettiConfezione = ({ voceId, conf, indice }) => modifica(async ({ voci }) => {
  const v = await req(voci.get(voceId));
  if (!v || v.confezioni.some((c) => c.id === conf.id)) return;
  v.confezioni.splice(indice, 0, conf);
  voci.put({ ...v, modificato: new Date().toISOString() });
});
export const aggiungiConfezioni = (voceId, nuove, togli) => modifica(async ({ voci }) => {
  const v = await req(voci.get(voceId));
  if (!v) throw new Error('Voce non trovata');
  v.confezioni = [...v.confezioni.filter((c) => c.id !== togli), ...nuove];
  voci.put({ ...v, modificato: new Date().toISOString() });
});

/** Replaces everything in a single transaction: either it all succeeds or the previous data stays untouched. */
export const sostituisciTutto = ({ voci: nv, foto: nf, creato }, modalita) => tx('readwrite', async ({ voci, foto, imp }) => {
  voci.clear(); foto.clear();
  for (const v of nv) voci.put(v);
  for (const f of nf) foto.put(f);
  imp.put(modalita, 'modalita');
  imp.put(creato, 'elencoDel');
  imp.delete('modificheDa');
});
/** Backup confirmed. Changes made after the file was created keep the reminder on. */
export const backupFatto = (creato) => tx('readwrite', async ({ voci, imp }) => {
  const dopo = (await req(voci.getAll())).map((v) => v.modificato).filter((m) => m > creato).sort()[0];
  if (dopo) imp.put(dopo, 'modificheDa'); else imp.delete('modificheDa');
  imp.put(creato, 'ultimoBackup');
});
