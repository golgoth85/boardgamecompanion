# BoardGameCompanion — roadmap

Ramo operativo `main`. Riordino documentale del 18 dicembre 2026.

Aggiornamento: 2026-12-22. Fase: P8A completata (schema 31 in produzione); revisione UI generale in PR; uniformità UI Ludoteca/Catalogo/scheda e Assistente AI distribuiti. Restano le attività residue sotto.

## Stato
Ludoteca per gioco, aggiunta tramite barcode, ricerca e acquisizione regolamenti e RAG sono implementati. Main comprende provider AI aggiuntivi, ricerca DeepSeek/Groq secondo ruolo e descrizioni AI dei giochi. Per contratti di fase e attività di prodotto resta `docs/ROADMAP.md`; architettura in `docs/ARCHITECTURE.md`.

## Ultimo intervento

- **2026-12-22, nuova UI per Ludoteca, scheda gioco e Partite, con ritorno alla precedente**. Distribuito `500a491` su main, schema 31 invariato. Ludoteca con scatole intere e centrate su una mensola (voto ed espansioni restano sulla copertina), filtri rapidi Giocati/Mai giocati e grandezza regolabile. Scheda gioco a schede (Panoramica, Regole, Partite, Espansioni, Video), su schermo largo con testata a tutta larghezza. Diario a riquadri per gioco e giorno, stesso fondo blu.
  - Carattere della nuova UI: Titillium Web (OFL, file locali nei pesi 400/600/700), al posto di Figtree su richiesta del proprietario. A 1440 px i comandi della Ludoteca tornano su una riga.
  - Nuova UI estesa a tutte le sezioni: Catalogo, Esplora e Partite → Giochi sulla mensola, scheda del catalogo con la testata della scheda gioco, podio con scatole intere; Raccolte, Suggerimenti, Wishlist, Crowdfunding, Assistente, profili, statistiche, pagine dei regolamenti e finestre con stesse testate, misure e superfici (`ui-nuova-sezioni.css`). Menu blu. L'effetto al passaggio sulla scatola vale anche con schermo touch o animazioni di sistema disattivate.
  - La UI precedente si riattiva da «Torna alla UI precedente» nel menu o da Impostazioni → Generale → Visualizzazione; vale per dispositivo (`localStorage` `bgc.ui`). Ha gli stessi dati e le stesse funzioni.
  - Passata la suite applicativa. DOM e stili calcolati della UI precedente identici alla produzione su 11 pagine a 1440 e 390 px. E2E eseguiti con Playwright Python in cartella temporanea: 60 passati, compresi i 5 nuovi; 8 falliti, gli stessi già su `009ffe6`. Backup del codice in `/workspace/_prod/BoardGameCompanion/boardgamecompanion.backup-ui-copertine-20261222-500a491`.

## Attività aperte
- `test_real_transport_retries_share_one_absolute_deadline` (soglia 0,3 s) fallisce con il NAS carico, anche su `30ebf32`: renderlo indipendente dal carico.
- Otto E2E falliscono da prima della nuova UI (classifiche, sala trofei, suggerimenti, voto personale, liste/wishlist, tre del registro partite): aggiornarli o correggere il codice.
- UI precedente, vista a lista da telefono: le righe usano le colonne del desktop e i titoli risultano tagliati. Corretto solo nella nuova.
- Accettazione fisica Wake-on-LAN soltanto col PC predisposto dal proprietario: spento/sleep → risveglio → LM Studio pronto → operazione richiesta riuscita. Non attivarlo come prova documentale.
- Regolamenti ufficiali IT/EN al posto dei ripieghi, solo con identità esatta e provenienza verificata.
- Volume/retention delle notifiche e ulteriori priorità di prodotto da docs/ROADMAP.

## Decisioni conservate
- Non riaprire incidenti barcode/ricerca universale senza nuova evidenza. I backup WIP del 15 ottobre sono superati, non da importare integralmente: `docs/handoff/2026-10-17-residual-audit.md`.
- Prova Trail conclusa il 22 ottobre: non adottato come integrazione automatica; misure in `docs/TRAIL-PILOT.md`.
- Vecchia adozione NAS Control, provisioning/poller CI e attestazioni non sono gate applicativi. Deploy e percorsi nell'AGENTS; codice applicativo, commit documentali e verifiche runtime restano distinti.

## Per approfondire

[Dettagli e storico](ROADMAP-DETTAGLI.md) — Interventi precedenti, migrazioni, versioni e backup per data. La voce sulla PR del 27 ottobre è da verificare prima di riprendere la revisione.
