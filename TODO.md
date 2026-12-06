# UCF — TODO / Roadmap

Questo documento raccoglie i prossimi sette step di sviluppo del progetto Universal Code Formatter. Gli elementi sono organizzati per fasi e possono essere spuntati man mano che vengono completati.

## 1. Core Engine — Config Loader, Resolver e Runner

- [x] Implementare il caricamento di `.ucfrc.json`.
- [x] Definire e validare lo schema della configurazione, con errori chiari e indicazione del campo non valido.
- [x] Implementare la risoluzione delle regole per linguaggio, formatter e progetto.
- [x] Definire precedenze e fallback: il formatter esplicito per linguaggio prevale; in assenza si usa il rilevamento delle capacità degli adapter; i conflitti non vengono risolti arbitrariamente.
- [x] Implementare pattern di esclusione glob e directory escluse (supporto .gitignore-style di base).
- [x] Gestire mapping espliciti e conflitti quando più adapter dichiarano supporto per lo stesso file.
- [x] Implementare un Runner centrale per orchestrare gli adapter.
- [x] Aggiungere test unitari per config loader, resolver, scanner e runner.
- [x] Eseguire build, typecheck e test del monorepo su un ambiente Node.js/pnpm e correggere eventuali errori emersi.

**Stato della fase:** implementazione del Core, collegamento alla CLI e verifiche del monorepo completati. L'utente ha confermato il successo di `pnpm install`, `pnpm build`, `pnpm typecheck` e `pnpm test` su Windows.

## 2. Stabilizzazione degli adapter esistenti

- [x] Uniformare gestione degli errori e risultati tra tutti gli adapter.
- [x] Aggiungere timeout e cancellazione dei processi esterni tramite il runner condiviso del Core.
- [ ] Verificare exit code e output dei formatter reali (Prettier, PHP-CS-Fixer, rustfmt, gofmt, Ruff e clang-format); la suite automatizzata è stata eseguita, ma alcuni test adapter risultano saltati su Windows.
- [x] Migliorare i messaggi quando un formatter o un plugin richiesto non è installato.
- [x] Aggiungere test automatizzati per gli adapter con eseguibili mock e per il runner dei processi (test con formatter reali ancora da eseguire).
- [ ] Verificare il comportamento con file ignorati, file vuoti, percorsi con spazi e progetti multi-linguaggio.
- [ ] Completare la verifica cross-platform: la build, il typecheck e la suite sono passati su Windows, ma i test mock POSIX-only degli adapter sono stati saltati e serve una verifica mirata.

**Stato della fase:** build, typecheck e suite monorepo superati su Windows (con test POSIX-only saltati); il test Prettier è stato corretto e confermato dall'utente. Restano da verificare i formatter reali e i casi di file ignorati/vuoti, percorsi con spazi e progetti multi-linguaggio. È stato aggiunto il percorso di esecuzione Windows per PHP-CS-Fixer tramite `php`, ancora da verificare su un progetto reale. La fase non è ancora completamente validata.

## 3. Completamento della CLI

- [x] Collegare i comandi operativi (`scan`, `format`, `check`, `config`, `doctor`) alla configurazione risolta dal Core; i comandi informativi e `install` usano il contesto di progetto pertinente.
- [x] Implementare `ucf check --diff` con diff leggibile (diff unificato per Prettier e output nativo per PHP-CS-Fixer, gofmt e Ruff; rustfmt genera il diff confrontando l'output formattato).
- [x] Aggiungere output strutturato iniziale `--json` per list, languages, config, doctor, init, scan, format e check.
- [x] Implementare `ucf languages` usando le capacità dichiarate dagli adapter.
- [x] Implementare `ucf config` per ispezionare e validare la configurazione.
- [x] Implementare `ucf install` per Prettier e PHP-CS-Fixer con conferma interattiva e opt-in esplicito `--yes`; gli altri tool mostrano istruzioni senza installazione automatica.
- [x] Migliorare `ucf doctor` con diagnostica per configurazione valida/non valida, adapter richiesti, formatter mancanti, versioni disponibili, mapping sconosciuti e plugin Prettier opzionali.
- [x] Aggiungere test CLI per diagnostica JSON, formatter sconosciuti e configurazione non valida.
- [ ] Valutare esecuzione parallela controllata e reporting del progresso.

## 4. Espansione degli adapter

Checklist minima per un adapter: dichiarare linguaggi/estensioni o discovery dinamica; implementare `isAvailable` e, quando possibile, `getVersion`; supportare `format` e `check`; riportare file e codici di errore; gestire timeout e `AbortSignal`; passare i percorsi come argomenti separati senza shell; produrre diff in modalità check quando possibile; testare file vuoti, percorsi con spazi, tool mancante e comportamento Windows/POSIX.

- [x] Definire la checklist iniziale di conformità per ogni nuovo adapter (capability detection, version, availability, format/check, diff, timeout/cancellation, safe argv, missing-tool errors, Windows tests).
- [x] Aggiungere `clang-format` per C e C++ con format/check, diff, versione e test mock (test POSIX-only; validazione Windows ancora da completare).
- [ ] Valutare adapter per Java.
- [ ] Valutare adapter per Ruby.
- [ ] Valutare adapter per SQL.
- [ ] Valutare adapter per Kotlin.
- [ ] Valutare ulteriori formatter in base alla domanda e alla qualità delle integrazioni.
- [ ] Documentare per ogni adapter linguaggi, file supportati, installazione, configurazione e limiti.

## 5. API JavaScript / TypeScript

- [x] Progettare un'API pubblica iniziale per usare UCF da Node.js tramite `createUcf`.
- [x] Esporre scansione, risoluzione e runner tramite `scan`, `format` e `check`.
- [x] Supportare root del progetto e configurazione esplicita tramite opzioni di `createUcf`.
- [x] Definire contratti TypeScript pubblici e documentati.
- [x] Aggiungere test per l'uso come libreria, indipendentemente dalla CLI.

## 6. Estensione Visual Studio Code

- [ ] Creare un package separato per l'estensione VS Code, riutilizzando il Core UCF.
- [ ] Implementare `DocumentFormattingEditProvider`.
- [ ] Implementare Format on Save.
- [ ] Supportare il range formatting quando l'adapter lo consente.
- [ ] Aggiungere diagnostica per formatter mancanti o configurazione non valida.
- [ ] Aggiungere status bar e indicazione del formatter selezionato.
- [ ] Implementare auto-detection del progetto e dei linguaggi.
- [ ] Evitare duplicazioni della logica di discovery e risoluzione già presente nel Core.

## 7. Test, compatibilità e documentazione

- [ ] Definire una matrice di test per sistemi operativi e versioni Node.js supportate.
- [ ] Eseguire typecheck, build e test dell'intero monorepo.
- [ ] Aggiungere test end-to-end dei comandi CLI su progetti di esempio multi-linguaggio.
- [ ] Verificare installazione e utilizzo da workspace pnpm e da progetti esterni.
- [ ] Verificare packaging e pubblicazione dei package, senza pubblicare release finché non approvato.
- [ ] Documentare architettura, configurazione, adapter, troubleshooting e sviluppo di nuovi adapter.
- [ ] Aggiornare README ed esempi in base al comportamento effettivamente implementato.

---

## Nota

CI/CD, release automation e pubblicazione automatica sono intenzionalmente rimandati a una fase successiva, da affrontare solo quando le funzionalità principali e la suite di test saranno stabili.
