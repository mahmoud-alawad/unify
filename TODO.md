# UCF — TODO / Roadmap

## 1. Stabilizzazione degli adapter e validazione reale

- [x] Aggiungere smoke test d'integrazione con i binari reali Prettier, Ruff, gofmt, rustfmt e clang-format.
- [x] Verificare in tali smoke test exit code, check non distruttivo, format, file vuoti/minimali e percorsi con spazi.
- [x] Estendere gli smoke test reali a PHP-CS-Fixer, Pint, PHPCS, google-java-format, Rufo, SQLFluff e ktfmt.
- [ ] Eseguire i test reali su progetti rappresentativi e correggere eventuali differenze di versione/CLI.

## 2. Compatibilità cross-platform

- [x] Aggiungere GitHub Actions per Windows, macOS e Linux.
- [x] Configurare build, typecheck, test e typecheck VS Code con Node.js 20, 22 e 24 in CI.
- [x] Aggiungere un job Linux dedicato ai formatter reali.
- [x] Attendere i risultati CI della matrice Windows/macOS/Linux e correggere le regressioni cross-platform emerse (PR P0 #3).
- [ ] Aggiungere smoke test con formatter reali su Windows e macOS, oltre al job Linux.

## 3. Distribuzione e release

- [ ] Verificare installazione/link da workspace pnpm e progetti esterni.
- [ ] Verificare packaging VSIX e flussi reali in VS Code.
- [ ] Preparare packaging e pubblicazione dei package solo dopo approvazione esplicita.
