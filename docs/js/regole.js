// Pure rules: dates, statuses, search, file validation. No DOM, no storage.
export const FORME = ['compresse', 'capsule', 'bustine', 'sciroppo', 'gocce', 'aerosol', 'crema', 'collirio', 'spray', 'altro'];
export const CATEGORIE = ['febbre e dolore', 'tosse e respiro', 'gola', 'intestino e stomaco', 'allergia', 'occhi', 'pelle',
  'antibiotici', 'ginecologia e contraccezione', 'vie urinarie', 'vitamine e minerali'];
export const UNITA = ['giorni', 'settimane', 'mesi'];
export const STATI = {
  scaduto: 'Scaduto', scadenza: 'In scadenza', valido: 'Valido', senzadata: 'Senza data', noncasa: 'Non in casa',
};
export const FORMATO = 1;
export const SOGLIA_BASE = 60;
export const GIORNI_BACKUP = 30;

const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const utc = (s) => new Date(`${s}T00:00:00Z`);
const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Today as YYYY-MM-DD in the phone's own time zone. */
export const oggi = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const giorniTra = (a, b) => Math.round((utc(b) - utc(a)) / 864e5);

export function dataValida(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return !!m && +m[1] >= 1990 && +m[1] <= 2100 && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= daysInMonth(+m[1], +m[2]);
}
export const scadenzaValida = (s) => /^\d{4}-\d{2}$/.test(s) ? dataValida(`${s}-01`) : dataValida(s);

/** Last usable day printed on the box: month-only dates last until the end of that month. */
export function finoAl(scadenza) {
  if (!scadenza) return '';
  if (scadenza.length > 7) return scadenza;
  const [y, m] = scadenza.split('-').map(Number);
  return `${scadenza}-${pad(daysInMonth(y, m))}`;
}

/** Last usable day after opening ('' when unknown). */
export function termineApertura(aperta, validita) {
  if (!aperta || !validita) return '';
  const d = utc(aperta);
  if (validita.unita === 'mesi') {
    const day = d.getUTCDate();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + validita.n);
    d.setUTCDate(Math.min(day, daysInMonth(d.getUTCFullYear(), d.getUTCMonth() + 1)));
  } else d.setUTCDate(d.getUTCDate() + validita.n * (validita.unita === 'settimane' ? 7 : 1));
  return iso(d);
}

/** { stato, data, giorni, perApertura } for one package. */
export function statoConfezione(c, soglia = SOGLIA_BASE, today = oggi()) {
  const stampata = finoAl(c.scadenza);
  const termine = termineApertura(c.aperta, c.validita);
  const perApertura = !!termine && (!stampata || termine < stampata);
  const data = perApertura ? termine : stampata;
  if (!data) return { stato: 'senzadata', data: '', giorni: null, perApertura: false };
  const giorni = giorniTra(today, data);
  return { stato: giorni < 0 ? 'scaduto' : giorni <= soglia ? 'scadenza' : 'valido', data, giorni, perApertura };
}

export const statiVoce = (v, soglia, today) => v.confezioni.length
  ? [...new Set(v.confezioni.map((c) => statoConfezione(c, soglia, today).stato))] : ['noncasa'];
export const tutteScadute = (v, today) => v.confezioni.length > 0
  && v.confezioni.every((c) => statoConfezione(c, 0, today).stato === 'scaduto');

export const itData = (s) => !s ? '' : s.slice(0, 10).split('-').reverse().join('/');
export const normalizza = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim();

export function filtra(voci, { testo = '', categoria = '', tipo = '', stato = '' }, soglia, today) {
  const parole = normalizza(testo).split(' ').filter(Boolean);
  return voci.filter((v) => {
    const dove = normalizza(`${v.nome} ${v.uso} ${v.note}`);
    return parole.every((p) => dove.includes(p))
      && (!categoria || v.categorie.includes(categoria))
      && (!tipo || v.tipo === tipo)
      && (!stato || (stato === 'verificare' ? v.daVerificare : statiVoce(v, soglia, today).includes(stato)));
  }).sort((a, b) => a.nome.localeCompare(b.nome, 'it', { sensitivity: 'base', numeric: true }));
}

/** Expired and expiring packages, oldest first. */
export const elencoScadenze = (voci, soglia, today) => voci
  .flatMap((voce) => voce.confezioni.map((conf) => ({ voce, conf, s: statoConfezione(conf, soglia, today) })))
  .filter((x) => x.s.stato === 'scaduto' || x.s.stato === 'scadenza')
  .sort((a, b) => a.s.data.localeCompare(b.s.data) || a.voce.nome.localeCompare(b.voce.nome, 'it'));

export const backupInRitardo = (modificheDa, now = Date.now()) => !!modificheDa && now - Date.parse(modificheDa) > GIORNI_BACKUP * 864e5;

// ---------- shared file format ----------
export class FileNonValido extends Error {}
const no = (m) => { throw new FileNonValido(m); };
const str = (x, campo, max = 20000) => {
  if (x === undefined || x === null) return '';
  if (typeof x !== 'string' || x.length > max) no(`Il campo "${campo}" non è leggibile.`);
  return x;
};
const FOTO = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/;
const istante = (x, campo) => { if (typeof x !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(x) || Number.isNaN(Date.parse(x))) no(`La data "${campo}" non è valida.`); return new Date(x).toISOString(); };

function leggiValidita(x) {
  if (x === undefined || x === null) return null;
  if (!Number.isInteger(x.n) || x.n < 1 || x.n > 999 || !UNITA.includes(x.unita)) no('Una validità dopo l\'apertura non è valida.');
  return { n: x.n, unita: x.unita };
}

/** Returns a clean copy or throws FileNonValido: nothing is stored before the whole file has been checked. */
export function leggiFile(testo) {
  let j;
  try { j = JSON.parse(testo.replace(/^\uFEFF/, '')); } catch { no('Il file non è un elenco di FARMAdietto oppure è danneggiato.'); }
  if (!j || j.app !== 'farmadietto' || !Number.isInteger(j.formato) || !Array.isArray(j.voci)) no('Il file non è un elenco di FARMAdietto.');
  if (j.formato > FORMATO) no('Il file è stato creato con una versione più recente dell\'app. Aggiorna l\'app e riprova.');
  if (j.formato < 1) no('Il file ha un formato sconosciuto.');
  const ids = new Set();
  const id = (x) => { const s = str(x, 'id', 100); if (!s || ids.has(s)) no('Il file contiene elementi doppi o senza identificativo.'); ids.add(s); return s; };
  const foto = (j.foto ?? []);
  if (!Array.isArray(foto)) no('Le foto non sono leggibili.');
  const pulite = foto.map((f) => {
    if (!f || typeof f.dati !== 'string' || !FOTO.test(f.dati)) no('Una foto è danneggiata.');
    return { id: id(f.id), dati: f.dati };
  });
  const disponibili = new Set(pulite.map((f) => f.id));
  const voci = j.voci.map((v) => {
    if (!v || typeof v !== 'object') no('Una voce non è leggibile.');
    const nome = str(v.nome, 'nome', 300).trim();
    if (!nome) no('Una voce è senza nome.');
    if (!['farmaco', 'integratore'].includes(v.tipo)) no(`Il tipo di "${nome}" non è valido.`);
    if (!Array.isArray(v.confezioni) || !Array.isArray(v.categorie ?? []) || !Array.isArray(v.foto ?? [])) no(`"${nome}" non è leggibile.`);
    for (const f of v.foto ?? []) if (!disponibili.has(f)) no(`Manca una foto di "${nome}".`);
    const u = v.ultimaConfezione;
    return {
      id: id(v.id), nome, tipo: v.tipo, forma: str(v.forma, 'forma', 100), uso: str(v.uso, 'per che cosa'), perChi: str(v.perChi, 'per chi'),
      quanto: str(v.quanto, 'quanto'), quando: str(v.quando, 'quando'), come: str(v.come, 'come'), note: str(v.note, 'note'),
      categorie: (v.categorie ?? []).map((c) => str(c, 'categoria', 100)).filter(Boolean),
      confezioni: v.confezioni.map((c) => {
        const scadenza = str(c?.scadenza, 'scadenza'), aperta = str(c?.aperta, 'aperta');
        if ((scadenza && !scadenzaValida(scadenza)) || (aperta && !dataValida(aperta))) no(`Una data di "${nome}" non è valida.`);
        return { id: id(c?.id), etichetta: str(c.etichetta, 'etichetta', 300), scadenza, quantita: str(c.quantita, 'quantità', 300), aperta, validita: leggiValidita(c.validita) };
      }),
      foto: [...(v.foto ?? [])], daVerificare: v.daVerificare === true, motivo: str(v.motivo, 'motivo'), modificato: istante(v.modificato, 'ultima modifica'),
      ...(u ? { ultimaConfezione: { etichetta: str(u.etichetta, 'etichetta', 300), quantita: str(u.quantita, 'quantità', 300), validita: leggiValidita(u.validita) } } : {}),
    };
  });
  const usate = new Set(voci.flatMap((v) => v.foto));
  return { creato: istante(j.creato, 'creazione'), voci, foto: pulite.filter((f) => usate.has(f.id)) };
}

export const creaFile = (voci, foto, creato = new Date().toISOString()) => JSON.stringify({ app: 'farmadietto', formato: FORMATO, creato, voci, foto });
