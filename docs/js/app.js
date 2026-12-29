import * as R from './regole.js';
import * as A from './archivio.js';
import { riduci } from './foto.js';

const $ = (s) => document.querySelector(s);
const schermo = $('#schermo');
let imp = {}, voci = [], sporco = false, attuale = '', precedente = '', invito = null;
const filtri = { testo: '', categoria: '', tipo: '', stato: '' };
let scorrimento = 0;
const VERIFICA = 'Verifica sempre il foglietto illustrativo o chiedi al medico o al farmacista.';

// ---------- small helpers ----------
/** Text is always inserted as text, never as HTML. */
function h(tag, p = {}, ...figli) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(p)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k in e && k !== 'list') e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...figli.flat(9).filter((x) => x !== null && x !== undefined && x !== false));
  return e;
}
const nid = () => crypto.randomUUID();
const principale = () => imp.modalita === 'principale';
const soglia = () => imp.soglia ?? R.SOGLIA_BASE;
const quando = (s) => new Date(s).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const itScad = (s) => s.length === 7 ? s.split('-').reverse().join('/') : R.itData(s);
const plurale = (n, uno, molti) => `${n} ${n === 1 ? uno : molti}`;
const tasto = (testo, onclick, classe = '') => h('button', { type: 'button', class: classe, onclick: protetto(onclick) }, testo);
const etichettaStato = (s) => h('span', { class: `stato ${s}` }, R.STATI[s]);
const maiuscola = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** Every action reports its errors instead of failing silently. */
const protetto = (fn) => async (...a) => {
  try { return await fn(...a); } catch (e) {
    if (e?.campo) { e.campo.focus(); }
    const pieno = e?.name === 'QuotaExceededError';
    await dialogo({ titolo: 'Attenzione', corpo: pieno ? 'Spazio esaurito sul telefono: la modifica non è stata salvata.' : e?.leggibile || e instanceof R.FileNonValido || e instanceof A.SolaLettura ? e.message : 'Operazione non riuscita. I dati già salvati non sono cambiati.', azioni: [{ testo: 'Ho capito', classe: 'primario' }] });
  }
};
const errore = (msg, campo) => Object.assign(new Error(msg), { leggibile: true, campo });

function dialogo({ titolo, corpo, azioni }) {
  return new Promise((ok) => {
    const msg = h('p', { class: 'errore', role: 'alert' });
    let esito = null;
    const d = h('dialog', { onclose: () => { d.remove(); ok(esito); } },
      h('h2', {}, titolo), typeof corpo === 'string' ? h('p', { class: 'righe' }, corpo) : corpo, msg,
      h('div', { class: 'azioni' }, azioni.map((a) => h('button', { type: 'button', class: a.classe ?? '', onclick: async () => {
        try { esito = a.leggi ? await a.leggi() : a.valore ?? null; d.close(); } catch (e) { msg.textContent = e.leggibile ? e.message : 'Operazione non riuscita.'; e.campo?.focus(); }
      } }, a.testo))));
    document.body.append(d);
    d.showModal();
  });
}
const conferma = async (titolo, corpo, si, classe = 'primario') => await dialogo({ titolo, corpo, azioni: [{ testo: si, valore: true, classe }, { testo: 'Annulla' }] }) === true;

let timerAvviso;
function avviso(testo, annulla) {
  clearTimeout(timerAvviso);
  const via = () => { $('#avviso').replaceChildren(); };
  $('#avviso').replaceChildren(h('div', { class: 'bolla' }, h('span', {}, testo),
    annulla && tasto('Annulla', async () => { via(); await annulla(); await aggiorna(); })));
  timerAvviso = setTimeout(via, annulla ? 10000 : 4000);
}
async function ricarica() { [imp, voci] = await Promise.all([A.leggiImpostazioni(), A.leggiVoci()]); }
async function aggiorna() { await ricarica(); disegna(); }
const vai = (h) => { if (location.hash === h) disegna(); else location.hash = h; };
const sostituisci = (h) => { history.replaceState(null, '', h); attuale = h; disegna(); scrollTo(0, 0); };
const indietro = () => precedente ? history.back() : vai('#/');

function scegliFile(p = {}) {
  return new Promise((ok) => {
    const i = h('input', { type: 'file', hidden: true, ...p });
    const fine = () => { i.remove(); ok([...i.files]); };
    i.addEventListener('change', fine);
    i.addEventListener('cancel', fine);
    document.body.append(i);
    i.click();
  });
}

// ---------- packages ----------
function editorScadenza(valore) {
  const [a = '', m = '', g = ''] = (valore ?? '').split('-');
  const mese = h('select', { 'aria-label': 'Mese di scadenza' }, h('option', { value: '' }, 'Mese'),
    Array.from({ length: 12 }, (_, i) => { const v = String(i + 1).padStart(2, '0'); return h('option', { value: v, selected: v === m }, v); }));
  const anno = h('input', { inputMode: 'numeric', maxLength: 4, placeholder: 'Anno', value: a, 'aria-label': 'Anno di scadenza' });
  const giorno = h('input', { inputMode: 'numeric', maxLength: 2, placeholder: 'Giorno', value: g, 'aria-label': 'Giorno di scadenza, facoltativo' });
  const senza = h('input', { type: 'checkbox', checked: valore === '', onchange: () => blocca() });
  const blocca = () => { for (const x of [mese, anno, giorno]) x.disabled = senza.checked; };
  blocca();
  const el = h('fieldset', {}, h('legend', {}, 'Scadenza'), h('div', { class: 'tre' }, mese, anno, giorno),
    h('p', { class: 'aiuto' }, 'Il giorno è facoltativo.'), h('label', { class: 'spunta' }, senza, 'Senza data'));
  /** '' = explicitly without a date, null = nothing entered yet. */
  const leggi = () => {
    if (senza.checked) return '';
    const y = anno.value.trim(), d = giorno.value.trim();
    if (!mese.value && !y && !d) return null;
    if (!mese.value) throw errore('Scegli il mese di scadenza, oppure segna "Senza data".', mese);
    if (!/^(\d{2}|\d{4})$/.test(y)) throw errore('Scrivi l\'anno di scadenza, per esempio 2028.', anno);
    if (d && !/^\d{1,2}$/.test(d)) throw errore('Il giorno di scadenza non è valido.', giorno);
    const s = `${y.length === 2 ? `20${y}` : y}-${mese.value}${d ? `-${d.padStart(2, '0')}` : ''}`;
    if (!R.scadenzaValida(s)) throw errore('Questa data di scadenza non esiste.', d ? giorno : anno);
    return s;
  };
  return { el, leggi, campo: mese };
}
function editorConfezione(c, togli) {
  const s = editorScadenza(c.scadenza);
  const etichetta = h('input', { value: c.etichetta, placeholder: 'Es. compresse, scatola grande' });
  const quantita = h('input', { value: c.quantita, placeholder: 'Es. 12 compresse' });
  const aperta = h('input', { type: 'date', value: c.aperta, max: R.oggi() });
  const n = h('input', { inputMode: 'numeric', maxLength: 3, value: c.validita?.n ?? '', placeholder: 'Quanto', 'aria-label': 'Validità dopo l\'apertura, numero' });
  const unita = h('select', { 'aria-label': 'Validità dopo l\'apertura, unità' }, R.UNITA.map((u) => h('option', { selected: u === (c.validita?.unita ?? 'mesi') }, u)));
  const el = h('div', { class: 'confezione' }, s.el,
    h('details', { open: !!(c.etichetta || c.quantita || c.aperta || c.validita) }, h('summary', {}, 'Quantità, apertura e altro'),
      h('label', {}, 'Etichetta', etichetta), h('label', {}, 'Quantità', quantita),
      h('label', {}, 'Aperta il', aperta),
      h('fieldset', {}, h('legend', {}, 'Validità dopo l\'apertura'), h('div', { class: 'due' }, n, unita))),
    togli && tasto('Togli questa confezione', togli, 'pericolo leggero'));
  const leggi = () => {
    const scadenza = s.leggi();
    if (aperta.value && (!R.dataValida(aperta.value) || aperta.value > R.oggi())) throw errore('La data di apertura non è valida o è nel futuro.', aperta);
    const k = n.value.trim();
    if (k && !/^[1-9]\d{0,2}$/.test(k)) throw errore('La validità dopo l\'apertura deve essere un numero intero.', n);
    return { id: c.id, etichetta: etichetta.value.trim(), scadenza, quantita: quantita.value.trim(), aperta: aperta.value, validita: k ? { n: +k, unita: unita.value } : null };
  };
  return { el, leggi, campo: s.campo };
}
const nuovaConfezione = (base = {}) => ({ id: nid(), etichetta: '', scadenza: undefined, quantita: '', aperta: '', validita: null, ...base });
const obbliga = (x, campo) => { if (x === null) throw errore('Indica la scadenza, oppure segna "Senza data".', campo); return x; };

async function dialogoConfezione(voce, dopo) {
  const e = editorConfezione(nuovaConfezione(voce.confezioni.length ? {} : voce.ultimaConfezione));
  const c = await dialogo({ titolo: `Nuova confezione di ${voce.nome}`, corpo: e.el, azioni: [
    { testo: 'Aggiungi', classe: 'primario', leggi: () => { const x = e.leggi(); obbliga(x.scadenza, e.campo); return x; } }, { testo: 'Annulla' }] });
  if (!c) return;
  await A.aggiungiConfezioni(voce.id, [c]);
  sporco = false;
  await ricarica();
  (dopo ?? disegna)();
  avviso('Confezione aggiunta');
}
async function ricomprata(voce, conf) {
  const s = editorScadenza(undefined);
  const togli = h('input', { type: 'checkbox', checked: true });
  const scadenza = await dialogo({ titolo: `${voce.nome}: nuova confezione`, corpo: h('div', {}, s.el, h('label', { class: 'spunta' }, togli, 'Togli la vecchia confezione')), azioni: [
    { testo: 'Salva', classe: 'primario', leggi: () => ({ s: obbliga(s.leggi(), s.campo) }) }, { testo: 'Annulla' }] });
  if (!scadenza) return;
  await A.aggiungiConfezioni(voce.id, [nuovaConfezione({ etichetta: conf.etichetta, validita: conf.validita, scadenza: scadenza.s })], togli.checked ? conf.id : undefined);
  await aggiorna();
  avviso('Nuova confezione salvata');
}
async function buttata(voce, conf) {
  const x = await A.togliConfezione(voce.id, conf.id);
  await aggiorna();
  if (x) avviso(`${voce.nome}: confezione eliminata`, () => A.rimettiConfezione(x));
}
function dettaglioScadenza(c, s) {
  if (!s.data) return 'Scadenza non indicata';
  const tempo = s.giorni < 0 ? `da ${plurale(-s.giorni, 'giorno', 'giorni')}` : s.giorni === 0 ? 'ultimo giorno' : `tra ${plurale(s.giorni, 'giorno', 'giorni')}`;
  return `${s.perApertura ? `Da usare entro il ${R.itData(s.data)} (dopo l'apertura)` : `Scadenza ${itScad(c.scadenza)}`} · ${tempo}`;
}
const azioniConfezione = (v, c) => principale() && h('div', { class: 'due' }, tasto('Buttata', () => buttata(v, c), 'pericolo leggero'), tasto('Ricomprata', () => ricomprata(v, c)));

// ---------- screens ----------
const testata = (titolo, ...altro) => h('header', {}, h('h1', {}, titolo), altro);
const rigaIndietro = () => tasto('‹ Indietro', indietro, 'testo');
const dataElenco = () => !principale() && h('p', { class: 'fascia' }, imp.elencoDel ? `Elenco aggiornato al ${quando(imp.elencoDel)}` : 'Nessun elenco caricato');

function elenco() {
  const lista = h('div', { class: 'lista' }), conta = h('p', { class: 'tenue', role: 'status' });
  const riempi = () => {
    const r = R.filtra(voci, filtri, soglia());
    conta.textContent = plurale(r.length, 'voce', 'voci');
    lista.replaceChildren(...r.map((v) => h('a', { class: 'riga', href: `#/voce/${v.id}` },
      h('strong', {}, v.nome), v.uso && h('span', { class: 'uso' }, v.uso),
      v.confezioni.length ? v.confezioni.map((c) => { const s = R.statoConfezione(c, soglia()); return h('span', { class: 'scad' }, etichettaStato(s.stato), s.data && (s.perApertura ? `entro ${R.itData(s.data)}` : itScad(c.scadenza)), c.etichetta && ` (${c.etichetta})`); })
        : h('span', { class: 'scad' }, etichettaStato('noncasa')),
      v.daVerificare && h('span', { class: 'verifica' }, '⚠ Da verificare'))));
    if (!r.length) lista.append(h('p', { class: 'vuoto' }, voci.length ? 'Nessuna voce corrisponde alla ricerca.' : principale() ? 'L\'armadietto è vuoto. Tocca "Aggiungi" per inserire la prima voce.' : 'Tocca "Aggiorna elenco" e scegli il file ricevuto.'));
  };
  const scelta = (chiave, nome, opzioni) => h('select', { 'aria-label': nome, class: filtri[chiave] ? 'attivo' : '', onchange: (e) => { filtri[chiave] = e.target.value; e.target.className = e.target.value ? 'attivo' : ''; riempi(); } },
    h('option', { value: '' }, nome), opzioni.map(([v, t]) => h('option', { value: v, selected: filtri[chiave] === v }, t)));
  const categorie = [...new Set(voci.flatMap((v) => v.categorie))].sort((a, b) => a.localeCompare(b, 'it'));
  if (filtri.categoria && !categorie.includes(filtri.categoria)) filtri.categoria = '';
  riempi();
  return [testata('FARMAdietto'), dataElenco(),
    !principale() && tasto('Aggiorna elenco', aggiornaElenco, 'primario largo'),
    principale() && R.backupInRitardo(imp.modificheDa) && h('div', { class: 'allarme lieve' }, h('p', {}, `Hai modifiche senza backup dal ${R.itData(R.oggi(new Date(imp.modificheDa)))}.`), tasto('Fai il backup', () => invia(true), 'primario')),
    h('input', { type: 'search', placeholder: 'Cerca nome, uso, note', 'aria-label': 'Cerca', value: filtri.testo, oninput: (e) => { filtri.testo = e.target.value; riempi(); } }),
    h('div', { class: 'filtri' }, scelta('categoria', 'Categoria', categorie.map((c) => [c, maiuscola(c)])), scelta('tipo', 'Tipo', [['farmaco', 'Farmaci'], ['integratore', 'Integratori']]),
      scelta('stato', 'Stato', [...Object.entries(R.STATI), ['verificare', 'Da verificare']])),
    conta, lista];
}

function scheda(id) {
  const v = voci.find((x) => x.id === id);
  if (!v) return [rigaIndietro(), h('p', { class: 'vuoto' }, 'Questa voce non c\'è più.')];
  const campo = (nome, testo, sempre) => (testo || sempre) && h('section', { class: 'campo' }, h('h2', {}, nome), h('p', { class: testo ? 'righe' : 'tenue' }, testo || 'Non indicato'));
  const foto = h('div', { class: 'foto' });
  if (v.foto.length) A.leggiFoto(v.foto).then((f) => foto.replaceChildren(...f.map((x, i) => h('button', { type: 'button', 'aria-label': `Ingrandisci la foto ${i + 1}`, onclick: () => ingrandisci(x.dati) }, h('img', { src: x.dati, alt: `Foto ${i + 1} di ${v.nome}` })))));
  return [rigaIndietro(), dataElenco(),
    R.tutteScadute(v) && h('div', { class: 'allarme', role: 'alert' }, h('strong', {}, 'SCADUTO'), h('p', {}, v.confezioni.length > 1 ? 'Tutte le confezioni sono scadute: non usarle.' : 'La confezione è scaduta: non usarla.')),
    testata(v.nome, h('p', { class: 'tenue' }, [maiuscola(v.tipo), v.forma, ...v.categorie].filter(Boolean).join(' · '))),
    v.daVerificare && h('div', { class: 'allarme lieve' }, h('strong', {}, '⚠ Da verificare'), v.motivo && h('p', { class: 'righe' }, v.motivo)),
    campo('Per che cosa', v.uso, true), campo('Per chi', v.perChi), campo('Quanto', v.quanto, true), campo('Quando', v.quando), campo('Come prenderlo', v.come), campo('Note', v.note),
    h('p', { class: 'fascia' }, VERIFICA),
    h('section', {}, h('h2', {}, 'Confezioni'), v.confezioni.length ? v.confezioni.map((c) => {
      const s = R.statoConfezione(c, soglia());
      return h('div', { class: 'confezione' }, h('p', {}, etichettaStato(s.stato), c.etichetta && h('strong', {}, ` ${c.etichetta}`)), h('p', {}, dettaglioScadenza(c, s)),
        s.perApertura && c.scadenza && h('p', { class: 'tenue' }, `Scadenza stampata: ${itScad(c.scadenza)}`),
        c.quantita && h('p', {}, `Quantità: ${c.quantita}`), c.aperta && h('p', {}, `Aperta il ${R.itData(c.aperta)}`),
        c.validita && h('p', {}, `Dopo l'apertura vale ${c.validita.n} ${c.validita.n === 1 ? { giorni: 'giorno', settimane: 'settimana', mesi: 'mese' }[c.validita.unita] : c.validita.unita}`), azioniConfezione(v, c));
    }) : h('p', {}, etichettaStato('noncasa'), ' Nessuna confezione.'),
    principale() && tasto('Aggiungi confezione', () => dialogoConfezione(v), 'largo')),
    v.foto.length > 0 && h('section', {}, h('h2', {}, 'Foto'), foto),
    h('p', { class: 'tenue' }, `Ultima modifica: ${quando(v.modificato)}`),
    principale() && h('div', { class: 'due' }, tasto('Elimina', () => elimina(v), 'pericolo leggero'), tasto('Modifica', () => vai(`#/modifica/${v.id}`), 'primario'))];
}
async function elimina(v) {
  if (!await conferma(`Eliminare ${v.nome}?`, 'Elimini tutta la scheda, foto comprese. Se hai solo finito la confezione, usa "Buttata": le informazioni restano.', 'Elimina scheda', 'pericolo')) return;
  const x = await A.eliminaVoce(v.id);
  await ricarica();
  sostituisci('#/');
  if (x) avviso(`${v.nome} eliminato`, () => A.ripristinaVoce(x));
}
function ingrandisci(dati) {
  const img = h('img', { src: dati, alt: 'Foto ingrandita', onclick: () => img.classList.toggle('grande') });
  const d = h('dialog', { class: 'visore', onclose: () => d.remove() }, h('div', { class: 'scorri' }, img), h('p', {}, 'Tocca la foto per ingrandirla.'), tasto('Chiudi', () => d.close(), 'primario'));
  document.body.append(d);
  d.showModal();
}

function modulo(id) {
  const prima = id && voci.find((x) => x.id === id);
  if (id && !prima) return scheda(id);
  if (!principale()) return [rigaIndietro(), h('p', { class: 'vuoto' }, 'In Consultazione l\'elenco non si può modificare.')];
  const v = prima ? structuredClone(prima) : { id: nid(), nome: '', tipo: 'farmaco', forma: '', uso: '', perChi: '', quanto: '', quando: '', come: '', note: '', categorie: [], confezioni: [nuovaConfezione()], foto: [], daVerificare: false, motivo: '' };
  const tocca = () => { sporco = true; };
  const omonimo = () => { const n = R.normalizza(nome.value); return n && voci.find((x) => x.id !== v.id && R.normalizza(x.nome) === n); };
  const doppio = h('div');
  const nome = h('input', { value: v.nome, required: true, autocomplete: 'off', onchange: () => {
    const o = omonimo();
    doppio.replaceChildren(...(o ? [h('div', { class: 'allarme lieve' }, h('p', {}, `"${o.nome}" esiste già.`), !prima && tasto('Aggiungi una confezione a quella voce', () => dialogoConfezione(o, () => sostituisci(`#/voce/${o.id}`))))] : []));
  } });
  const scelta = (val, op) => h('select', {}, op.map(([x, t]) => h('option', { value: x, selected: x === val }, t)));
  const tipo = scelta(v.tipo, [['farmaco', 'Farmaco'], ['integratore', 'Integratore']]);
  const forma = scelta(v.forma, [['', 'Non indicata'], ...[...new Set([...R.FORME, ...(v.forma ? [v.forma] : [])])].map((f) => [f, maiuscola(f)])]);
  const area = (val, righe = 2) => h('textarea', { rows: Math.max(righe, val.split('\n').length), value: val });
  const t = { uso: area(v.uso), perChi: area(v.perChi, 1), quanto: area(v.quanto), quando: area(v.quando, 1), come: area(v.come), note: area(v.note) };
  // categories
  const cat = new Set(v.categorie), chips = h('div', { class: 'chips' }), nuovaCat = h('input', { placeholder: 'Altra categoria', maxLength: 60, 'aria-label': 'Altra categoria' });
  const disegnaCat = () => chips.replaceChildren(...[...new Set([...R.CATEGORIE, ...voci.flatMap((x) => x.categorie), ...cat])].map((c) => h('label', { class: 'chip' }, h('input', { type: 'checkbox', checked: cat.has(c), onchange: (e) => { if (e.target.checked) cat.add(c); else cat.delete(c); } }), maiuscola(c))));
  const aggiungiCat = () => { const c = nuovaCat.value.trim().toLowerCase(); if (c) { cat.add(c); nuovaCat.value = ''; tocca(); disegnaCat(); } };
  disegnaCat();
  // packages
  const boxConf = h('div');
  let editori = [];
  const metti = (c) => { const e = editorConfezione(c, () => { editori = editori.filter((x) => x !== e); e.el.remove(); tocca(); }); editori.push(e); boxConf.append(e.el); };
  v.confezioni.forEach(metti);
  // photos
  const boxFoto = h('div', { class: 'foto' }), nuove = [];
  let ids = [...v.foto];
  const miniatura = (f) => { const el = h('div', {}, h('img', { src: f.dati, alt: 'Foto' }), tasto('Togli', () => { ids = ids.filter((x) => x !== f.id); el.remove(); tocca(); }, 'pericolo leggero')); return el; };
  if (ids.length) A.leggiFoto(ids).then((f) => boxFoto.prepend(...f.map(miniatura)));
  const aggiungiFoto = async (p) => {
    for (const file of await scegliFile({ accept: 'image/*', ...p })) {
      let dati;
      try { dati = await riduci(file); } catch { throw errore('Questa immagine non si può leggere. Prova con un\'altra foto.'); }
      const f = { id: nid(), dati };
      nuove.push(f); ids.push(f.id); boxFoto.append(miniatura(f)); tocca();
    }
  };
  const verificare = h('input', { type: 'checkbox', checked: v.daVerificare }), motivo = area(v.motivo, 1);
  const salva = async () => {
    if (!nome.value.trim()) throw errore('Per salvare serve almeno il nome.', nome);
    aggiungiCat();
    const confezioni = editori.map((e) => e.leggi());
    const o = omonimo();
    if (o && (!prima || R.normalizza(prima.nome) !== R.normalizza(nome.value))) {
      const r = await dialogo({ titolo: `"${o.nome}" esiste già`, corpo: prima ? 'Esiste un\'altra voce con questo nome.' : 'Puoi aggiungere la confezione alla voce esistente: gli altri campi scritti qui non saranno salvati.', azioni: [
        !prima && { testo: 'Aggiungi confezione a quella voce', valore: 'unisci', classe: 'primario' }, { testo: prima ? 'Salva comunque' : 'Crea una voce separata', valore: 'separa' }, { testo: 'Annulla' }].filter(Boolean) });
      if (!r) return;
      if (r === 'unisci') return dialogoSenzaData(confezioni, async (c) => { await A.aggiungiConfezioni(o.id, c); await finito(o.id); });
    }
    await dialogoSenzaData(confezioni, async (c) => {
      const { ultimaConfezione, ...resto } = v;
      await A.salvaVoce({ ...resto, ...(!c.length && ultimaConfezione ? { ultimaConfezione } : {}), nome: nome.value.trim(), tipo: tipo.value, forma: forma.value,
        ...Object.fromEntries(Object.entries(t).map(([k, x]) => [k, x.value.trim()])), categorie: [...cat], confezioni: c, foto: ids, daVerificare: verificare.checked, motivo: verificare.checked ? motivo.value.trim() : '' }, nuove.filter((f) => ids.includes(f.id)));
      await finito(v.id);
    });
  };
  const dialogoSenzaData = async (confezioni, fn) => {
    if (confezioni.some((c) => c.scadenza === null) && !await conferma('Manca la scadenza', 'Una confezione non ha la scadenza. Vuoi salvarla senza data? Potrai aggiungerla dopo.', 'Salva senza data')) return;
    await fn(confezioni.map((c) => ({ ...c, scadenza: c.scadenza ?? '' })));
  };
  const finito = async (dove) => {
    sporco = false;
    await ricarica();
    if (precedente === `#/voce/${dove}`) history.back(); else sostituisci(`#/voce/${dove}`);
    avviso('Salvato');
  };
  const f = h('form', { noValidate: true, oninput: tocca, onsubmit: (e) => { e.preventDefault(); protetto(salva)(); } },
    h('label', {}, 'Nome (obbligatorio)', nome), doppio,
    h('div', { class: 'due' }, h('label', {}, 'Tipo', tipo), h('label', {}, 'Forma', forma)),
    h('section', {}, h('h2', {}, 'Confezioni'), boxConf, tasto('Aggiungi confezione', () => { metti(nuovaConfezione(editori.length ? {} : v.ultimaConfezione)); tocca(); }, 'largo')),
    h('label', {}, 'Per che cosa', t.uso), h('label', {}, 'Per chi', t.perChi), h('label', {}, 'Quanto (es. adulti e bambini, con l\'età)', t.quanto), h('label', {}, 'Quando', t.quando), h('label', {}, 'Come prenderlo', t.come), h('label', {}, 'Note', t.note),
    h('fieldset', {}, h('legend', {}, 'Categorie'), chips, h('div', { class: 'due' }, nuovaCat, tasto('Aggiungi', aggiungiCat))),
    h('section', {}, h('h2', {}, 'Foto'), h('p', { class: 'aiuto' }, 'Per esempio la scatola o la tabella dei dosaggi del foglietto.'), boxFoto,
      h('div', { class: 'due' }, tasto('Scatta foto', () => aggiungiFoto({ capture: 'environment' })), tasto('Dalla galleria', () => aggiungiFoto({ multiple: true })))),
    h('label', { class: 'spunta' }, verificare, 'Da verificare'), h('label', {}, 'Che cosa verificare', motivo),
    h('div', { class: 'fisso' }, tasto('Annulla', indietro), h('button', { type: 'submit', class: 'primario' }, 'Salva')));
  return [testata(prima ? 'Modifica' : 'Nuova voce'), f];
}

function scadenze() {
  const x = R.elencoScadenze(voci, soglia());
  return [testata('Scadenze'), dataElenco(), h('p', { class: 'tenue' }, `Confezioni scadute o che scadono entro ${soglia()} giorni.`),
    x.length ? h('div', { class: 'lista' }, x.map(({ voce, conf, s }) => h('div', { class: 'confezione' },
      h('a', { href: `#/voce/${voce.id}` }, h('strong', {}, voce.nome), conf.etichetta && ` (${conf.etichetta})`), h('p', {}, etichettaStato(s.stato)), h('p', {}, dettaglioScadenza(conf, s)), azioniConfezione(voce, conf))))
      : h('p', { class: 'vuoto' }, 'Niente di scaduto o in scadenza.')];
}

// ---------- files ----------
async function invia(backup) {
  const creato = new Date().toISOString();
  const { voci: v, foto } = await A.leggiTutto();
  const testo = R.creaFile(v, foto, creato);
  R.leggiFile(testo); // never hand out a file this app could not reopen
  // .txt because phones' share menus accept it more widely than .json
  const file = new File([testo], `farmadietto-${backup ? 'backup' : 'elenco'}-${R.oggi()}.txt`, { type: 'text/plain' });
  const mb = file.size / 1048576;
  const peso = mb < 0.1 ? 'meno di 0,1 MB' : `${mb.toFixed(1).replace('.', ',')} MB`;
  const condivide = !!navigator.canShare?.({ files: [file] });
  const esito = await dialogo({ titolo: backup ? 'Backup pronto' : 'Elenco pronto', corpo: `${plurale(v.length, 'voce', 'voci')}, ${plurale(foto.length, 'foto', 'foto')}, ${peso}.\n${backup ? 'Salvalo fuori dal telefono, per esempio su Google Drive.' : 'Invialo all\'altro telefono, per esempio con WhatsApp.'}\nIl file non ha password: chi lo riceve può leggerlo.`, azioni: [
    condivide && { testo: 'Condividi', classe: 'primario', leggi: async () => {
      try { await navigator.share({ files: [file], title: file.name }); return 'ok'; } catch (e) {
        if (e.name === 'AbortError') throw errore('Condivisione annullata.');
        throw errore('Il telefono non permette di condividere questo file. Usa "Salva file".');
      }
    } },
    { testo: 'Salva file', classe: condivide ? '' : 'primario', leggi: () => {
      const url = URL.createObjectURL(file);
      const a = h('a', { href: url, download: file.name });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      return 'ok';
    } }, { testo: 'Annulla' }].filter(Boolean) });
  if (esito === 'ok' && backup && await dialogo({ titolo: 'Il backup è al sicuro?', corpo: 'L\'app non può controllarlo. Verifica che il file sia arrivato dove volevi salvarlo.', azioni: [{ testo: 'Sì, è salvato', valore: true, classe: 'primario' }, { testo: 'No, ricordamelo' }] })) {
    await A.backupFatto(creato);
    await aggiorna();
    avviso('Backup registrato');
  }
}
async function scegliElenco() {
  const [f] = await scegliFile();
  if (!f) return null;
  if (f.size > 300 * 1048576) throw errore('Il file è troppo grande.');
  return R.leggiFile(await f.text());
}
const riassunto = (d) => `${plurale(d.voci.length, 'voce', 'voci')}, ${plurale(d.voci.reduce((n, v) => n + v.confezioni.length, 0), 'confezione', 'confezioni')}, ${plurale(d.foto.length, 'foto', 'foto')}`;
async function carica(modalita, titolo) {
  const d = await scegliElenco();
  if (!d) return;
  const ora = await A.leggiTutto();
  const riferimento = principale() ? voci.map((v) => v.modificato).sort().pop() : imp.elencoDel;
  const vecchio = ora.voci.length && riferimento && d.creato < riferimento;
  const corpo = `File del ${quando(d.creato)}:\n${riassunto(d)}.${ora.voci.length ? `\n\nSostituirà i dati presenti su questo telefono:\n${riassunto(ora)}.` : ''}${vecchio ? `\n\n⚠ ATTENZIONE: il file è più vecchio dei dati presenti (${quando(riferimento)}).` : ''}`;
  if (!await conferma(titolo, corpo, vecchio ? 'Sostituisci con il file più vecchio' : ora.voci.length ? 'Sostituisci' : 'Carica', vecchio ? 'pericolo' : 'primario')) return;
  await A.sostituisciTutto(d, modalita);
  await ricarica();
  chiediPersistenza();
  if (modalita === 'principale' || !location.hash) sostituisci('#/'); else disegna();
  avviso(`Elenco caricato: ${plurale(d.voci.length, 'voce', 'voci')}`);
}
const aggiornaElenco = () => carica('consultazione', 'Aggiornare l\'elenco?');

// ---------- settings, first run ----------
const chiediPersistenza = async () => { try { return await navigator.storage?.persisted?.() || await navigator.storage?.persist?.() || false; } catch { return false; } };
const installata = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const iphone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function istruzioni(aperte) {
  const android = h('div', {}, h('h3', {}, 'Android (Chrome)'), h('ol', {}, ['Tocca i tre puntini in alto a destra.', 'Tocca "Aggiungi a schermata Home" o "Installa app".', 'Conferma e apri FARMAdietto dalla nuova icona.'].map((x) => h('li', {}, x))),
    invito && tasto('Installa ora', async () => { const i = invito; invito = null; await i.prompt(); disegna(); }, 'primario largo'));
  const ios = h('div', {}, h('h3', {}, 'iPhone (Safari)'), h('ol', {}, ['Apri questa pagina con Safari.', 'Tocca il pulsante Condividi (quadrato con la freccia in su).', 'Scegli "Aggiungi alla schermata Home" e conferma.', 'Apri FARMAdietto dalla nuova icona e solo allora inserisci i dati: quelli scritti in Safari potrebbero non passare all\'app.'].map((x) => h('li', {}, x))));
  return h('details', { class: 'confezione', open: aperte }, h('summary', {}, 'Come installare l\'app'), iphone() ? [ios, android] : [android, ios]);
}
const spiegazione = () => h('p', {}, 'I dati restano solo su questo telefono. Se lo perdi o cancelli i dati dell\'app, puoi recuperarli solo da un backup.');

function benvenuto() {
  const inizia = (m) => async () => { await A.scriviImpostazione('modalita', m); chiediPersistenza(); await ricarica(); sostituisci('#/'); };
  return [testata('FARMAdietto', h('p', {}, 'Il promemoria dei farmaci che hai in casa.')), !installata() && istruzioni(true),
    h('h2', {}, 'Come vuoi iniziare?'),
    h('div', { class: 'scelte' }, tasto([h('strong', {}, 'Inizia da zero'), h('span', {}, 'Crei il tuo armadietto su questo telefono.')], inizia('principale'), 'primario'),
      tasto([h('strong', {}, 'Carica un file'), h('span', {}, 'Hai già un backup o un file con i dati iniziali.')], () => carica('principale', 'Caricare questo file?')),
      tasto([h('strong', {}, 'Consulta l\'elenco di un\'altra persona'), h('span', {}, 'Solo lettura: ricevi il file e lo apri qui.')], inizia('consultazione'))),
    spiegazione(), h('p', { class: 'tenue' }, `È un promemoria: non calcola dosi e non consiglia farmaci. ${VERIFICA}`)];
}
async function cambiaModalita(m) {
  if (m === imp.modalita) return;
  const ok = m === 'consultazione'
    ? await conferma('Passare a Consultazione?', `Su questo telefono non potrai più modificare l'elenco, e caricando un file ricevuto sostituirai i dati presenti.${imp.modificheDa ? '\n\n⚠ Hai modifiche non ancora salvate in un backup.' : ''}`, 'Passa a Consultazione')
    : await conferma('Passare a Principale?', 'Potrai modificare l\'elenco su questo telefono. Le modifiche non arriveranno all\'altro telefono: evita di tenere due telefoni principali per lo stesso armadietto.', 'Passa a Principale');
  if (!ok) return disegna();
  if (m === 'consultazione' && voci.length) await A.scriviImpostazione('elencoDel', voci.map((v) => v.modificato).sort().pop());
  await A.scriviImpostazione('modalita', m);
  await aggiorna();
}
/** Printed list: one table per type, same columns as a hand-made sheet. */
const COLONNE = ['Nome', 'Per che cosa', 'Per chi', 'Quanto', 'Quando', 'Come prenderlo', 'Scadenza + note'];
function confezioneStampata(c) {
  const s = R.statoConfezione(c, soglia());
  const data = s.data ? (s.perApertura ? `da usare entro il ${R.itData(s.data)}` : itScad(c.scadenza)) : '';
  return h('p', {}, [data, c.etichetta, c.quantita].filter(Boolean).join(' · '), data || c.etichetta || c.quantita ? ' ' : '', s.stato !== 'valido' && h('b', {}, R.STATI[s.stato]));
}
function tabellaStampata(titolo, elenco) {
  const testo = (x) => h('td', { class: 'righe' }, x);
  return elenco.length > 0 && [h('h2', {}, titolo), h('table', {},
    h('thead', {}, h('tr', {}, COLONNE.map((c) => h('th', { scope: 'col' }, c)))),
    h('tbody', {}, elenco.map((v) => h('tr', {},
      h('th', { scope: 'row' }, v.nome, v.forma && v.forma !== 'altro' && h('small', {}, v.forma)),
      [v.uso, v.perChi, v.quanto, v.quando, v.come].map(testo),
      h('td', {}, v.confezioni.length ? v.confezioni.map(confezioneStampata) : h('p', {}, h('b', {}, R.STATI.noncasa)),
        v.note && h('p', { class: 'righe' }, v.note),
        v.daVerificare && h('p', {}, h('b', {}, v.motivo ? 'Da verificare: ' : 'Da verificare'), v.motivo))))))];
}
function stampa() {
  const r = R.filtra(voci, {}, soglia());
  $('#stampa').replaceChildren(h('h1', {}, 'FARMAdietto'), h('p', {}, `Elenco stampato il ${R.itData(R.oggi())} · ${plurale(r.length, 'voce', 'voci')}. ${VERIFICA}`),
    ...[tabellaStampata('Farmaci', r.filter((v) => v.tipo !== 'integratore')), tabellaStampata('Integratori', r.filter((v) => v.tipo === 'integratore'))].flat().filter(Boolean));
  window.print();
}
function impostazioni() {
  const persistente = h('p', { class: 'tenue' }, '…');
  chiediPersistenza().then((x) => { persistente.textContent = x ? '✓ Archiviazione protetta: il telefono non cancella i dati da solo per fare spazio.' : 'Il telefono non ha ancora concesso l\'archiviazione protetta. Installa l\'app e fai backup regolari.'; });
  const s = h('input', { inputMode: 'numeric', maxLength: 3, value: soglia(), 'aria-label': 'Giorni di preavviso' });
  const radio = (m, nome, testo) => h('label', { class: 'spunta' }, h('input', { type: 'radio', name: 'modalita', checked: imp.modalita === m, onchange: protetto(() => cambiaModalita(m)) }), h('span', {}, h('strong', {}, nome), h('br'), testo));
  const blocco = (t, ...x) => h('section', { class: 'confezione' }, h('h2', {}, t), x);
  return [testata('Impostazioni'), dataElenco(),
    blocco('Uso di questo telefono', radio('principale', 'Principale', 'Può modificare l\'elenco.'), radio('consultazione', 'Consultazione', 'Solo lettura.')),
    principale() ? blocco('Altro telefono', h('p', {}, 'Crea il file da inviare al telefono in Consultazione.'), tasto('Invia elenco aggiornato', () => invia(false), 'primario largo'))
      : blocco('Elenco', tasto('Aggiorna elenco', aggiornaElenco, 'primario largo')),
    principale() && blocco('Backup', spiegazione(), h('p', { class: 'tenue' }, imp.ultimoBackup ? `Ultimo backup: ${quando(imp.ultimoBackup)}` : 'Nessun backup registrato.', imp.modificheDa ? ' Ci sono modifiche non salvate nel backup.' : ''),
      tasto('Fai il backup', () => invia(true), 'primario largo'), tasto('Ripristina da un file', () => carica('principale', 'Ripristinare questo file?'), 'largo')),
    blocco('Avviso di scadenza', h('label', {}, 'Segnala "in scadenza" quando mancano (giorni)', h('div', { class: 'due' }, s, tasto('Salva', async () => {
      if (!/^\d{1,3}$/.test(s.value.trim())) throw errore('Scrivi un numero di giorni da 0 a 999.', s);
      await A.scriviImpostazione('soglia', +s.value); await aggiorna(); avviso('Soglia salvata');
    })))),
    blocco('Stampa o PDF', h('p', {}, 'Una tabella su fogli A4 orizzontali. Per il PDF scegli "Salva come PDF" tra le stampanti.'), tasto('Stampa l\'elenco', stampa, 'largo')),
    istruzioni(false), persistente,
    h('p', { class: 'tenue' }, navigator.serviceWorker?.controller ? '✓ Pronta per l\'uso senza connessione.' : 'Uso senza connessione non ancora pronto: chiudi e riapri l\'app con internet attivo.'),
    h('p', { class: 'tenue' }, VERIFICA)];
}

// ---------- navigation ----------
function disegna() {
  const [, pagina = '', id] = (location.hash || '#/').split('/');
  attuale = location.hash;
  const avviata = !!imp.modalita;
  schermo.replaceChildren(...(!avviata ? benvenuto() : pagina === 'voce' ? scheda(id) : pagina === 'modifica' ? modulo(id) : pagina === 'nuova' ? modulo() : pagina === 'scadenze' ? scadenze() : pagina === 'impostazioni' ? impostazioni() : elenco()).flat().filter(Boolean));
  const barra = $('#barra'), n = R.elencoScadenze(voci, soglia()).length;
  barra.hidden = !avviata || pagina === 'modifica' || pagina === 'nuova';
  const voceBarra = (dove, icona, testo, extra) => h('a', { href: `#/${dove}`, 'aria-current': pagina === dove ? 'page' : null }, h('span', { 'aria-hidden': 'true' }, icona), h('span', {}, testo, extra));
  barra.replaceChildren(voceBarra('', '☰', 'Elenco'), ...(principale() ? [voceBarra('nuova', '＋', 'Aggiungi')] : []), voceBarra('scadenze', '◷', 'Scadenze', n > 0 && ` (${n})`), voceBarra('impostazioni', '⚙', 'Impostazioni'));
}
window.addEventListener('hashchange', async () => {
  const nuovo = location.hash;
  if (nuovo === attuale) return;
  if (sporco) {
    // Put the form's address back, then ask.
    history.pushState(null, '', attuale);
    if (document.querySelector('dialog')) return;
    if (await conferma('Uscire senza salvare?', 'Le modifiche a questa voce andranno perse.', 'Esci senza salvare', 'pericolo')) { sporco = false; history.back(); }
    return;
  }
  document.querySelectorAll('dialog').forEach((d) => d.close());
  if (/^(#\/?)?$/.test(attuale)) scorrimento = scrollY;
  precedente = attuale || '#/';
  disegna();
  scrollTo(0, /^(#\/?)?$/.test(nuovo) ? scorrimento : 0);
});
window.addEventListener('beforeunload', (e) => { if (sporco) e.preventDefault(); });
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); invito = e; if (!sporco && !document.querySelector('dialog') && (!imp.modalita || location.hash === '#/impostazioni')) disegna(); });

// Reopened after a while: dates may have changed state.
let giorno = R.oggi(), registrazione;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  registrazione?.update().catch(() => {});
  if (R.oggi() !== giorno && !sporco && !document.querySelector('dialog')) { giorno = R.oggi(); disegna(); }
});

async function offline() {
  if (!navigator.serviceWorker) return;
  let richiesto = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (richiesto) location.reload(); });
  registrazione = await navigator.serviceWorker.register('sw.js');
  const proponi = () => {
    const w = registrazione.waiting;
    if (w && navigator.serviceWorker.controller) $('#novita').replaceChildren(h('div', { class: 'fascia' }, h('span', {}, 'Nuova versione disponibile. I tuoi dati restano.'), tasto('Aggiorna', () => {
      if (sporco) throw errore('Prima salva o annulla la modifica in corso.');
      richiesto = true; w.postMessage('attiva');
    }, 'primario')));
  };
  proponi();
  registrazione.addEventListener('updatefound', () => registrazione.installing?.addEventListener('statechange', proponi));
}

try {
  await ricarica();
  disegna();
  if (imp.modalita) chiediPersistenza();
} catch {
  schermo.replaceChildren(h('h1', {}, 'FARMAdietto'), h('p', {}, 'Non riesco ad aprire l\'archivio di questo telefono. Chiudi l\'app e riaprila. Se usi la navigazione in incognito, apri il link in una finestra normale.'));
}
offline().catch(() => {});
