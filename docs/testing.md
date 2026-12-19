# Testing and compatibility matrix

Unify requires Node.js 20 or newer. The GitHub Actions workflow verifies the monorepo on Windows, macOS, and Linux with Node.js 20, 22, and 24. A separate Ubuntu job runs the integration suite against real formatter executables. A distribution job builds the workspace, exercises the CLI from a separate pnpm workspace consumer package, packages the VS Code extension, and verifies that the VSIX contains its manifest and bundled entry point. A green CI run is the evidence that a matrix cell passed; local/manual checks are not represented as CI results.

## Automated checks

From the repository root:

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm typecheck
pnpm test
pnpm --filter vscode typecheck
pnpm --filter vscode package
node scripts/test-workspace-consumer.mjs
```

GitHub Actions runs the build, typecheck, and tests for each OS/Node combination. The distribution job additionally installs the CLI as a dependency of a separate pnpm workspace consumer fixture and exercises its version, init, config validation, scan, format, and check commands. It then creates the VSIX and inspects its archive entries.

## Real formatter integration tests

The real-binary smoke test exercises the actual adapter implementations for Prettier, Ruff, gofmt, rustfmt, and clang-format:

```bash
node scripts/test-real-formatters.mjs
```

The test skips an adapter when its executable is not installed and fails if no supported real formatter is available. For each available tool it verifies a dirty file is rejected by `check`, the source remains unchanged after `check`, `format` succeeds, the formatted file passes `check`, a valid empty/minimal source file is accepted, and paths containing spaces work.

The dedicated Ubuntu CI job installs Node dependencies, Python/Ruff, Go/gofmt, Rust/rustfmt, and clang-format before running this test. Additional formatters (PHP-CS-Fixer, Pint, PHPCS, google-java-format, Rufo, SQLFluff, and ktfmt) can be tested locally by extending the same fixture pattern when their runtimes are installed.

## External project and workspace checks

The automated consumer smoke test covers CLI installation through the pnpm workspace protocol and the main project bootstrap/formatting commands. The following broader scenarios remain manual follow-up coverage:

1. Install the CLI from a packed/published artifact in a completely independent project with no monorepo ancestor.
2. Run `unify doctor` against projects with missing and present formatter binaries.
3. Install the generated VSIX into a disposable VS Code profile.
4. Verify document formatting, `editor.formatOnSave`, Prettier range formatting, diagnostics, multi-root workspaces, and cleanup of temporary files.

## Packaging

Build and package locally; do not publish a release as part of this validation:

```bash
pnpm --filter vscode package
```

CI verifies that the generated VSIX contains `extension/package.json` and `extension/dist/extension.js`. This is a packaging smoke test, not a full VS Code runtime test. The CLI and adapter package manifests expose their compiled `dist` entry points. A registry publish is deliberately outside this validation and requires explicit approval.
