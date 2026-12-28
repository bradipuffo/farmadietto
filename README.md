# FARMAdietto

App web installabile (PWA) in italiano per ricordare quali farmaci e integratori si hanno in casa e quando scadono.
Funziona senza connessione, senza account e senza server: i dati restano solo sul telefono di chi la usa.

È un promemoria: non calcola dosi e non consiglia farmaci. Verifica sempre il foglietto illustrativo o chiedi al medico o al farmacista.

## Cartelle
- `docs/`: l'app pubblicata con GitHub Pages (ramo `main`, cartella `/docs`).
- `test/`: prove automatiche, solo con dati inventati. `test/fixtures/formato-1.json` è un file creato con la prima versione: non va modificato, serve a verificare che i vecchi dati si aprano ancora.
- `strumenti/`: numero di versione e icone.
- `dati-privati/`: solo sul computer, esclusa dal repository.

## Prima di pubblicare un aggiornamento
1. `npm run versione` aggiorna `docs/sw.js`: senza questo passaggio i telefoni non ricevono la novità.
2. `npm test` deve passare per intero. Le prove nel browser richiedono Playwright; la variabile `PLAYWRIGHT` può indicarne la cartella.
3. Se cambia la struttura dei dati: aggiungere un passo a `MIGRAZIONI` in `docs/js/archivio.js` senza toccare i precedenti, aumentare `FORMATO` in `docs/js/regole.js`, continuare a leggere i formati vecchi e aggiungere un file di prova per ciascuno.
