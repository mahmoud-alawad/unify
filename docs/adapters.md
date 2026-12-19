# Bundled adapters

Unify delegates formatting to the tools below. Install each formatter in the environment or project where Unify runs; Unify does not silently download formatter binaries.

| Adapter              | Languages                 | Files                                                    | Formatter installation                                                                                                                | Check behavior                                                                                |
| -------------------- | ------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `prettier`           | Prettier parser discovery | Determined by installed Prettier and plugins             | Project dependency: `pnpm add -D prettier`                                                                                            | Formats in memory and compares output; unified diff                                           |
| `php-cs-fixer`       | PHP                       | `.php` (not `.blade.php`; Blade uses Prettier)           | `composer require --dev friendsofphp/php-cs-fixer`                                                                                    | Native dry-run and diff                                                                       |
| `pint`               | PHP                       | `.php`                                                   | `composer require --dev laravel/pint`                                                                                                 | `pint --test -v`                                                                              |
| `phpcs`              | PHP                       | `.php`                                                   | `composer require --dev squizlabs/php_codesniffer`                                                                                    | `phpcbf` to format, `phpcs --report=diff` to check                                            |
| `rustfmt`            | Rust                      | `.rs`                                                    | `rustup component add rustfmt`                                                                                                        | `rustfmt --check`; formatted output used for unified diff                                     |
| `gofmt`              | Go                        | `.go`                                                    | Install the Go toolchain                                                                                                              | `gofmt -d`                                                                                    |
| `ruff`               | Python                    | `.py`, `.pyi`                                            | `python -m pip install ruff`                                                                                                          | `ruff format --check --diff`                                                                  |
| `clang-format`       | C, C++                    | `.c`, `.h`, `.cc`, `.cpp`, `.cxx`, `.hh`, `.hpp`, `.hxx` | Install clang-format and add it to `PATH`                                                                                             | Runs formatter against source and compares output                                             |
| `google-java-format` | Java                      | `.java`                                                  | Install google-java-format and a compatible JDK; add executable to `PATH` or set `GOOGLE_JAVA_FORMAT_JAR` to the all-dependencies JAR | Formats to stdout and compares output; supports offset/length range formatting                |
| `rufo`               | Ruby                      | `.rb`, `.rake`, `.gemspec`                               | `gem install rufo`                                                                                                                    | Formats a temporary sibling copy and compares output                                          |
| `sqlfluff`           | SQL                       | `.sql`                                                   | `python -m pip install sqlfluff`                                                                                                      | Formats a temporary sibling copy and compares output                                          |
| `ktfmt`              | Kotlin                    | `.kt`, `.kts`                                            | Install the ktfmt CLI and add it to `PATH`, or set `KTFMT_JAR` to its all-dependencies JAR                                            | Formats a temporary sibling copy and compares output; supports offset/length range formatting |

## Opt-in tools

These adapters never run automatically; name them in `.unifyrc.json`. `unify init --autodetect` does so when it finds `biome.json` or `@biomejs/biome`, `eslint` in `package.json`, or `.sh` / `.toml` files.

| Adapter  | Languages                         | Files                                                     | Installation                                                        |
| -------- | --------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------- |
| `biome`  | JavaScript, TypeScript, JSON, CSS | `.js .jsx .mjs .cjs .ts .tsx .mts .cts .json .jsonc .css` | `pnpm add -D @biomejs/biome` (project `node_modules/.bin`, or PATH) |
| `shfmt`  | Shell                             | `.sh`, `.bash`                                            | Install shfmt and add it to `PATH`                                  |
| `taplo`  | TOML                              | `.toml`                                                   | `cargo install taplo-cli --locked`                                  |
| `eslint` | JavaScript, TypeScript, Vue (fix) | `.js .jsx .mjs .cjs .ts .tsx .mts .cts .vue`              | `pnpm add -D eslint` (project `node_modules/.bin`, or PATH)         |

### Fixers (`fix`)

A language may list extra tools that run **before** the formatter, so the formatter keeps the last word on layout:

```json
{
  "languages": {
    "typescript": { "formatter": "prettier", "fix": ["eslint"] }
  }
}
```

- `unify format` runs `eslint --fix`, then Prettier. `unify check` runs both without writing and fails if either would change the file.
- Only autofixable rule fixes are applied. Remaining lint problems are not reported or treated as errors; a failed ESLint run (bad config, crash) is.
- ESLint is not a linter integration: use ESLint's own editor extension for diagnostics.
- In VS Code, fixers run on a temporary copy of the buffer, so ESLint rules that depend on the exact file name may not apply.
- Project-local `node_modules/.bin` lookup is POSIX-only; on Windows these tools must be on `PATH`.

## Prettier plugins

The Prettier adapter optionally loads:

- SVG and XML (`.xml`, `.xsd`, `.xsl`, `.plist`, ...): `@prettier/plugin-xml`
- Twig: `@zackad/prettier-plugin-twig`
- Laravel Blade: `@shufo/prettier-plugin-blade`

Install only the plugins used by the project. Plugin names may also be declared in the existing Prettier configuration.

## Native configuration and limitations

Adapters intentionally preserve each formatter's native configuration model. For example, Prettier reads its project configuration, PHP-CS-Fixer reads its Composer project configuration, Rufo reads `.rufo`, and SQLFluff reads its SQLFluff configuration. Java, C/C++, Go, Rust, and Python tools use their own supported config files and command-line defaults. The ktfmt adapter explicitly enables its supported `.editorconfig` options and requires a JDK 11 or newer. google-java-format also requires a JDK capable of parsing the Java language level used by the source files.

Rufo and ktfmt do not currently expose a version string through the documented CLI interfaces, so `doctor` checks each tool's documented help command for availability and leaves their version fields empty.

Some tools do not expose a stable native diff. For Rufo, SQLFluff, and ktfmt, Unify formats a temporary copy in the same parent directory and compares the resulting text. This preserves project-level config discovery and leaves the original source untouched during `check`.

## Windows notes

- PHP-CS-Fixer uses the Composer-installed project proxy through `php` on Windows.
- Other external tools must be available as executable commands on `PATH`.
- Adapter tests that use injected Node.js mock executables are portable. Existing shell-shim tests marked POSIX-only still require a Windows-specific execution path or a real-tool smoke test.
