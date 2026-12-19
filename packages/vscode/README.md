# Unify

Formats documents with the formatter your project already uses, selected by [Unify](https://github.com/mahmoud-alawad/unify): Prettier, Ruff, rustfmt, gofmt, clang-format, PHP-CS-Fixer / Pint / PHPCS, google-java-format, Rufo, SQLFluff, ktfmt.

## Usage

Set **Unify** as the default formatter (`Format Document With…`), or run `Unify: Format Document`. The status bar shows the formatter chosen for the active file; click it to open the output log.

Formatter tools must be installed (project-local where applicable). Configure per-project behaviour in `.unifyrc.json`.

## Settings

- `unify.enable` — turn the formatting providers on or off.
- `unify.environment` — environment variables for formatter tools (`JAVA_HOME`, `KTFMT_JAR`, `GOOGLE_JAVA_FORMAT_JAR`, …). `${workspaceFolder}` is expanded.

## Security

The extension runs formatter executables and configuration found in your workspace, so it is disabled in untrusted workspaces and virtual file systems.
