# BoardGameCompanion — roadmap

Ramo operativo `main`. Riordino documentale del 18 dicembre 2026.

Aggiornamento: 2026-12-13. Fase: P8A completata (schema 31 in produzione); revisione UI generale in PR; uniformità UI Ludoteca/Catalogo/scheda e Assistente AI distribuiti. Restano le attività residue sotto.

## Stato
Ludoteca per gioco, aggiunta tramite barcode, ricerca e acquisizione regolamenti e RAG sono implementati. Main comprende provider AI aggiuntivi, ricerca DeepSeek/Groq secondo ruolo e descrizioni AI dei giochi. Per contratti di fase e attività di prodotto resta `docs/ROADMAP.md`; architettura in `docs/ARCHITECTURE.md`.

## Ultimo intervento

- **2026-12-13, Stasera, Al tavolo e Wrapped**. Distribuito `4524343` su main, schema 31 invariato. La Ludoteca propone giochi per profili presenti e numero totale, con durata media del gruppo quando disponibile, filtri per tipo di serata, esclusioni, sorpresa e combinazioni di due titoli. Dalle proposte e dalla scheda si apre il tavolo con cronometro, punteggi, primo giocatore, consultazione dei documenti e conferma nel diario. Bozza e scheda rapida con citazioni e correzioni rimangono nel browser. In Partite → Statistiche si trovano tempi, punteggi, duelli, serie, copertura, generi e meccaniche. Il prezzo per il calcolatore è temporaneo. Anno aggiunge calendario e Wrapped PNG.
  - Passata la suite applicativa con `python3 scripts/ci_local.py --skip-e2e`. Playwright Python assente. Prove mirate con ui-node su istanza isolata a 1440×900, 1280×850 e 390×844, salvataggi sintetici, risposte documentali simulate, ripresa del tavolo e download PNG. Dopo il riavvio controllati health, asset, proposte e coerenza dei totali annuali, poi percorso mobile in sola lettura. Backup del codice in `/workspace/_prod/BoardGameCompanion/boardgamecompanion.backup-serata-20261213-4524343`.

## Attività aperte
- Accettazione fisica Wake-on-LAN soltanto col PC predisposto dal proprietario: spento/sleep → risveglio → LM Studio pronto → operazione richiesta riuscita. Non attivarlo come prova documentale.
- Regolamenti ufficiali IT/EN al posto dei ripieghi, solo con identità esatta e provenienza verificata.
- Volume/retention delle notifiche e ulteriori priorità di prodotto da docs/ROADMAP.

## Decisioni conservate
- Non riaprire incidenti barcode/ricerca universale senza nuova evidenza. I backup WIP del 15 ottobre sono superati, non da importare integralmente: `docs/handoff/2026-10-17-residual-audit.md`.
- Prova Trail conclusa il 22 ottobre: non adottato come integrazione automatica; misure in `docs/TRAIL-PILOT.md`.
- Vecchia adozione NAS Control, provisioning/poller CI e attestazioni non sono gate applicativi. Deploy e percorsi nell'AGENTS; codice applicativo, commit documentali e verifiche runtime restano distinti.

## Per approfondire

[Dettagli e storico](ROADMAP-DETTAGLI.md) — Interventi precedenti, migrazioni, versioni e backup per data. La voce sulla PR del 27 ottobre è da verificare prima di riprendere la revisione.
