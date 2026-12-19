# Unify architecture

Unify is an orchestration layer. It delegates formatting to existing tools and does not implement language-specific formatting rules.

## Packages

- `@unify/core`: configuration loading, scanning, ignore matching, language detection, adapter resolution, process execution, diff generation, bounded runner, and the public `createUnify()` API.
- `@unify/cli`: command-line interface. It registers the bundled adapters and delegates discovery and execution to Core.
- `@unify/adapter-*`: thin integrations around external formatter CLIs or libraries.
- `vscode`: editor integration. It uses the Core API and the same adapter packages; it does not duplicate language detection or formatter selection.

## Formatting flow

1. Resolve the target and load the nearest `.unifyrc.json`.
2. Scan candidate files while applying default and project ignore patterns.
3. Detect each file's language.
4. Apply an explicit `languages.<language>.formatter` mapping when configured. Otherwise ask adapters whether they support the file.
5. Report unknown mappings and ambiguous adapter matches rather than selecting arbitrarily.
6. Group files by adapter and pass the groups to the Core runner.
7. Aggregate formatted files, unchanged files, diffs, issues, and errors.

## Adapter contract

An adapter has a stable name, supported languages and extensions (or dynamic detection), an availability check, and `format` and `check` operations. It may expose `getVersion`, `supportsFile`, and `formatRange` when appropriate.

Adapters receive absolute file paths, project cwd, an optional timeout, and an `AbortSignal`. The process helper uses `spawn()` with `shell: false`; command arguments are passed as an array, never interpolated into a shell command.

## Concurrency and progress

The Core runner accepts a bounded concurrency value from 1 to 32 and optional progress callbacks. It defaults to 1 to preserve predictable behavior. The CLI exposes this as `--concurrency N` and `--progress`; progress is written to stderr so JSON output remains machine-readable on stdout.

## Editor safety

The VS Code extension writes the current editor buffer to a temporary file beside the source document, invokes the normal Core resolver and adapter, reads the result, and returns a `TextEdit`. The original file is not passed to a write-mode adapter. Temporary files are removed after the operation.

Range formatting is an optional adapter capability. The extension only invokes it when the selected adapter implements `formatRange`; Prettier, google-java-format, and compatible ktfmt CLIs implement this capability.

## Installation policy

Normal formatting never installs external tools. The CLI's explicit `install` command currently supports Prettier and PHP-CS-Fixer and requires interactive confirmation or the explicit `--yes` flag. Other formatter tools remain managed through their native package managers.
