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

La copertura automatizzata per file ignorati, file vuoti, path con spazi e progetti multi-linguaggio è stata aggiunta nel Core, nei test adapter e nella CLI E2E; resta da eseguire dopo questo branch. I test reali con i binari formatter e la matrice OS/Node restano verifiche manuali aperte.

- [x] Uniformare gestione degli errori e risultati tra tutti gli adapter.
- [x] Aggiungere timeout e cancellazione dei processi esterni tramite il runner condiviso del Core.
- [ ] Verificare exit code e output dei formatter reali (Prettier, PHP-CS-Fixer, rustfmt, gofmt, Ruff, clang-format, google-java-format, Rufo, SQLFluff e ktfmt); i test con i binari reali non sono ancora stati eseguiti.
- [x] Migliorare i messaggi quando un formatter o un plugin richiesto non è installato.
- [x] Aggiungere test automatizzati per gli adapter con eseguibili mock e per il runner dei processi (test con formatter reali ancora da eseguire).
- [ ] Verificare il comportamento con file ignorati, file vuoti, percorsi con spazi e progetti multi-linguaggio; la copertura automatizzata è stata aggiunta in questo branch, ma non è ancora stata eseguita.
- [ ] Completare la verifica cross-platform: build, typecheck e suite erano passati su Windows prima di questo branch; i nuovi test e la nuova estensione non sono ancora stati verificati, e alcuni test mock POSIX-only restano da coprire.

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
- [x] Implementare esecuzione parallela controllata tra gruppi adapter (`--concurrency`, default 1, massimo 32) e reporting del progresso su stderr (`--progress`); aggiunti test unitari e CLI, esecuzione ancora da verificare nel monorepo.

## 4. Espansione degli adapter

Checklist minima per un adapter: dichiarare linguaggi/estensioni o discovery dinamica; implementare `isAvailable` e, quando possibile, `getVersion`; supportare `format` e `check`; riportare file e codici di errore; gestire timeout e `AbortSignal`; passare i percorsi come argomenti separati senza shell; produrre diff in modalità check quando possibile; testare file vuoti, percorsi con spazi, tool mancante e comportamento Windows/POSIX.

- [x] Definire la checklist iniziale di conformità per ogni nuovo adapter (capability detection, version, availability, format/check, diff, timeout/cancellation, safe argv, missing-tool errors, Windows tests).
- [x] Aggiungere `clang-format` per C e C++ con format/check, diff, versione e test mock (test POSIX-only; validazione Windows ancora da completare).
- [x] Aggiungere adapter Java tramite google-java-format, con format/check, diff e test mock portabili.
- [x] Aggiungere adapter Ruby tramite Rufo, con check su copia temporanea, diff e test mock portabili.
- [x] Aggiungere adapter SQL tramite SQLFluff, con check su copia temporanea, diff e test mock portabili.
- [x] Aggiungere adapter Kotlin tramite ktfmt, con check su copia temporanea, diff e test mock portabili.
- [x] Valutare ulteriori formatter: per questa iterazione sono stati aggiunti Java, Ruby, SQL e Kotlin; altri adapter restano guidati dalla domanda e dalla qualità delle CLI.
- [x] Documentare per ogni adapter linguaggi, file supportati, installazione, configurazione, modalità check e limiti in `docs/adapters.md`.

## 5. API JavaScript / TypeScript

- [x] Progettare un'API pubblica iniziale per usare UCF da Node.js tramite `createUcf`.
- [x] Esporre scansione, risoluzione e runner tramite `scan`, `format` e `check`.
- [x] Supportare root del progetto e configurazione esplicita tramite opzioni di `createUcf`.
- [x] Definire contratti TypeScript pubblici e documentati.
- [x] Aggiungere test per l'uso come libreria, indipendentemente dalla CLI.

## 6. Estensione Visual Studio Code

Il package, i provider, la diagnostica, la status bar, il riuso del Core e la capability range Prettier, Java e Kotlin sono implementati. Restano da eseguire build, packaging VSIX e smoke test nell'Extension Development Host su un ambiente locale.

- [x] Creare `packages/vscode` come package separato, con Core e adapter riutilizzati e build bundle VSIX configurata.
- [x] Implementare `DocumentFormattingEditProvider` usando buffer temporanei e `TextEdit`, senza passare il file originale in modalità write.
- [x] Integrare il provider con il normale flusso VS Code `editor.formatOnSave`.
- [x] Aggiungere capability opzionale `formatRange` e provider range; Prettier e google-java-format implementano il supporto nativo; ktfmt lo abilita solo se la CLI installata espone `--offset` e `--length`.
- [x] Aggiungere diagnostica VS Code e output channel per configurazioni non valide, mapping irrisolti e formatter mancanti.
- [x] Aggiungere status bar con il formatter risolto per il documento attivo.
- [x] Riutilizzare workspace folder, Core scanner, resolver e capability detection per auto-detection di progetto e linguaggio.
- [x] Mantenere discovery e risoluzione nel Core; l'estensione usa `createUcf` e i medesimi adapter.

## 7. Test, compatibilità e documentazione

Test CLI multi-linguaggio e documentazione sono stati aggiunti. Build/typecheck/test dell'intero monorepo, installazione in workspace/progetto esterno e packaging VSIX non sono stati eseguiti da questo ambiente e rimangono aperti.

- [x] Definire la matrice OS/Node e la checklist di validazione manuale in `docs/testing.md` (le celle non eseguite sono esplicitamente marcate pending).
- [ ] Eseguire typecheck, build e test dell'intero monorepo.
- [x] Aggiungere test end-to-end CLI su progetto multi-linguaggio con file ignorati e percorsi con spazi; esecuzione ancora da verificare.
- [ ] Verificare installazione/link e utilizzo da workspace pnpm e da progetti esterni; è stato aggiunto un test E2E che invoca la CLI da un package del workspace, ma l'installazione esterna resta da eseguire.
- [ ] Verificare packaging e pubblicazione dei package, senza pubblicare release finché non approvato.
- [x] Documentare architettura, configurazione, adapter, troubleshooting, test e sviluppo di nuovi adapter in `docs/`.
- [x] Aggiornare README, esempi CLI, API, adapter e VS Code in base alle funzionalità implementate.

---

## Nota

CI/CD, release automation e pubblicazione automatica sono intenzionalmente rimandati a una fase successiva, da affrontare solo quando le funzionalità principali e la suite di test saranno stabili.
