# Testing and compatibility matrix

UCF requires Node.js 20 or newer. The GitHub Actions workflow verifies the monorepo on Windows, macOS, and Linux with Node.js 20, 22, and 24. A separate Ubuntu job runs the integration suite against real formatter executables. A green CI run is the evidence that a matrix cell passed; local/manual checks are not represented as CI results.

## Automated checks

From the repository root:

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm typecheck
pnpm test
pnpm --filter vscode typecheck
```

GitHub Actions runs these commands for each OS/Node combination.

## Real formatter integration tests

The real-binary smoke test exercises the actual adapter implementations for Prettier, Ruff, gofmt, rustfmt, clang-format, PHP-CS-Fixer, Laravel Pint, PHP_CodeSniffer, google-java-format, Rufo, SQLFluff, and ktfmt:

```bash
node scripts/test-real-formatters.mjs
```

The test skips an adapter when its executable is not installed and fails if no supported real formatter is available. For each available tool it verifies a dirty file is rejected by `check`, the source remains unchanged after `check`, `format` succeeds, the formatted file passes `check`, a valid empty/minimal source file is accepted, and paths containing spaces work.

The dedicated Ubuntu CI job installs the required PHP, Ruby, Java, Python, Go, and Rust runtimes and formatter executables before running this test. PHP tools are installed globally through Composer; google-java-format and ktfmt are run from pinned JAR versions. The script skips an individual formatter only when its executable cannot be detected.

## External project and workspace checks

1. Install UCF packages in a pnpm workspace and run the CLI from a package subdirectory.
2. Link or install the CLI into a separate fixture project and verify local formatter resolution from that project's root.
3. Run `ucf init`, inspect the generated `.ucfrc.json`, then run `ucf doctor`, `ucf scan`, `ucf format`, and `ucf check`.
4. Package the VS Code extension with `pnpm --filter vscode package` and install the generated VSIX into a disposable VS Code profile.
5. Verify document formatting, `editor.formatOnSave`, Prettier range formatting, diagnostics, multi-root workspaces, and cleanup of temporary files.

## Packaging

Build and package locally; do not publish a release as part of this validation:

```bash
pnpm --filter vscode package
```

The CLI and adapter package manifests expose their compiled `dist` entry points. A registry publish is deliberately outside this validation and requires explicit approval.
