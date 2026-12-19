 <div align="center">
  <img src="./assets/unify-logo.svg" alt="Unify — Unify" width="180" />
  <h1>Unify</h1>
  <p><strong>One formatter interface for every language and project.</strong></p>
</div>

Unify is a language-agnostic formatting orchestrator. It detects files, resolves a configured formatter adapter, and runs the underlying tool without reimplementing its formatting rules.

## Project goals

- One CLI and configuration for multi-language repositories.
- Pluggable adapters for existing formatters (Prettier, PHP-CS-Fixer, Ruff, gofmt, rustfmt, and more).
- Safe execution of external tools without shell interpolation, with shared timeout and cancellation handling.
- Workspace scanning with ignore patterns.
- Editor integrations built on top of the same core engine.

## Status

Early development. Bundled adapters currently include Prettier (dynamic parser discovery), PHP-CS-Fixer (Composer-local PHP formatting), rustfmt (Rust toolchain), gofmt (Go toolchain), and Ruff (Python formatter), clang-format (C/C++), google-java-format (Java), Rufo (Ruby), SQLFluff (SQL), and ktfmt (Kotlin). SVG, Twig, and Laravel Blade can be enabled with optional Prettier plugins.

## Quick start

Requirements: Node.js 20+ and pnpm 9+.

```bash
pnpm install
pnpm build
pnpm --filter @unify/cli dev -- --help
pnpm add -D prettier
pnpm --filter @unify/cli dev -- format .
```

## Workspace layout

- `packages/core` — config loading/validation, language and adapter resolution, glob-aware scanning, adapter registry, and the central runner.
- `packages/cli` — command-line interface built on the core.
- `packages/adapters/prettier` — Prettier integration with dynamic parser discovery (no hard-coded extension allowlist).
- `packages/adapters/php-tools` — PHP-CS-Fixer, Laravel Pint, and PHP_CodeSniffer integrations using project Composer binaries.
- `packages/adapters/rustfmt` — Rust formatting through the active Rust toolchain.
- `packages/adapters/gofmt` — Go formatting through the Go toolchain.
- `packages/adapters/ruff` — Python formatting through Ruff.
- `packages/adapters/clang-format` — C and C++ formatting through clang-format.
- `packages/adapters/java` — Java formatting through google-java-format.
- `packages/adapters/ruby` — Ruby formatting through Rufo.
- `packages/adapters/sql` — SQL formatting through SQLFluff.
- `packages/adapters/kotlin` — Kotlin formatting through ktfmt.
- `packages/vscode` — Visual Studio Code extension using the Core API and bundled adapters.

## Configuration

Create `.unifyrc.json` in the project root. Unify loads the nearest config while walking up from the target directory. The explicit language-to-formatter mapping takes precedence over automatic adapter capability detection. If more than one adapter supports a file and no mapping is configured, Unify reports a conflict rather than choosing arbitrarily:

```json
{
  "languages": {
    "html": { "formatter": "prettier" },
    "css": { "formatter": "prettier" },
    "scss": { "formatter": "prettier" },
    "javascript": { "formatter": "prettier" },
    "typescript": { "formatter": "prettier" },
    "svg": { "formatter": "prettier" },
    "json": { "formatter": "prettier" },
    "twig": { "formatter": "prettier" },
    "blade": { "formatter": "prettier" },
    "php": { "formatter": "php-cs-fixer" },
    "rust": { "formatter": "rustfmt" },
    "go": { "formatter": "gofmt" },
    "python": { "formatter": "ruff" },
    "c": { "formatter": "clang-format" },
    "cpp": { "formatter": "clang-format" },
    "java": { "formatter": "google-java-format" },
    "ruby": { "formatter": "rufo" },
    "sql": { "formatter": "sqlfluff" },
    "kotlin": { "formatter": "ktfmt" }
  },
  "ignore": ["node_modules/**", "vendor/**", "dist/**"]
}
```

### Template language plugins

SVG, Twig, and Laravel Blade use optional Prettier plugins. The XML plugin handles SVG and XML files; the other two handle their respective template syntaxes:

```bash
pnpm add -D @prettier/plugin-xml @zackad/prettier-plugin-twig @shufo/prettier-plugin-blade
```

Install only the plugin(s) used by your project. External formatter processes use a 30-second default timeout (configurable through the Core runner API) and can be cancelled with an `AbortSignal`. Prettier runs in-process, so its timeout limits how long Unify waits for a formatting operation but cannot forcibly terminate JavaScript work already running. For PHP, install PHP-CS-Fixer with `composer require --dev friendsofphp/php-cs-fixer`. On Windows, the adapter invokes the Composer-installed PHP proxy through `php`, so both PHP and the project-local Composer dependency must be available. For Rust, install the formatter component with `rustup component add rustfmt` if it is not already available. For Go, install the Go toolchain and ensure `gofmt` is on your `PATH`. For C and C++, install clang-format and ensure `clang-format` is on your `PATH`. For Java, install google-java-format and a compatible JDK, then make `google-java-format` available on your `PATH`. For Ruby, install Rufo (`gem install rufo`). For SQL, install SQLFluff (`python -m pip install sqlfluff`). For Kotlin, install the ktfmt CLI and make `ktfmt` available on your `PATH`. For Python, install Ruff in your environment (for example, `python -m pip install ruff`) and ensure `ruff` is on your `PATH`. Unify never installs formatter tools or plugins automatically during normal formatting. The explicit `unify install <tool>` command currently supports project-local Prettier and Composer-local PHP-CS-Fixer, asks for confirmation, and accepts `--yes` only as an explicit approval. Other tools must currently be installed through their native package managers. Each adapter uses the project's local formatter and native configuration. PHP tools (`php-cs-fixer`, `pint`, `phpcs`) are looked up in the project's `vendor/bin` first, then fall back to a global install (Composer global bin directory or `PATH`).

## CLI

```bash
unify list
unify languages
unify config
unify config validate
unify scan .
unify format .
unify check .
unify check . --json
unify check . --concurrency 4 --progress
unify doctor
unify doctor --json
unify install prettier
unify install php-cs-fixer
```

`unify doctor` reports the active configuration status, configured and missing formatters, detected formatter versions, and optional Prettier plugins. Use `unify doctor --json` for machine-readable diagnostics. Use `--json` with `list`, `languages`, `config`, `doctor`, `scan`, `format`, and `check` for machine-readable output. `unify config` displays the nearest configuration; `unify config validate` also validates it and reports success. `unify check --diff` displays formatter differences without modifying files; `--diff --json` includes them in the JSON response. Use `--concurrency N` (1–32) to run independent adapter groups concurrently and `--progress` to write progress events to stderr. Concurrency defaults to 1.

## Visual Studio Code

The workspace includes a separate extension package at `packages/vscode`. It reuses the same Core resolver and formatter adapters, provides document formatting (including VS Code Format on Save when `editor.formatOnSave` is enabled), a formatter status item, and diagnostics for configuration or missing-tool errors.

Build it from the repository root:

```bash
pnpm install
pnpm build
pnpm --filter vscode typecheck
pnpm --filter vscode package
```

The extension writes the editor buffer to a short-lived temporary file beside the document, formats that temporary file, and returns a VS Code edit. It does not ask an adapter to modify the original document on disk. Range formatting is exposed only for adapters that implement the optional range capability; Prettier, google-java-format, and ktfmt versions that advertise offset/length support currently provide it.

See [the architecture guide](docs/architecture.md), [adapter reference](docs/adapters.md), [troubleshooting guide](docs/troubleshooting.md), [testing matrix](docs/testing.md), and [adapter development guide](docs/developing-adapters.md) for implementation details and validation steps.

## Design principles

1. Unify orchestrates formatters; it does not replace them.
2. Formatter execution is explicit and configurable.
3. Missing tools produce actionable diagnostics; Unify does not silently install tools.
4. File paths and arguments are passed to child processes without invoking a shell.
5. The core stays independent of any specific editor or build tool.

## JavaScript API

The Core package exposes a small programmatic API. Supply the adapters your application wants to make available; Core does not import concrete formatter packages itself:

```ts
import { createUnify } from "@unify/core";
import { PrettierAdapter } from "@unify/adapter-prettier";

const unify = createUnify({
  cwd: process.cwd(),
  adapters: [new PrettierAdapter()],
});

const scan = await unify.scan();
console.log(scan.files);

const check = await unify.check();
if (!check.success) {
  console.error(check.diffs, check.errors);
}

await unify.format();
```

The API supports `scan`, `format`, and `check`, accepts a target path, and passes optional `AbortSignal`, timeout, concurrency, and progress callback settings through to the Core runner.

## License

MIT
