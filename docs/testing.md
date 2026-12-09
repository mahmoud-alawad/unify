# Testing and compatibility matrix

UCF requires Node.js 20 or newer. The matrix below is the intended manual release-validation matrix; it is a plan, not a claim that every cell has already been executed.

| Operating system |      Node.js | Package manager | Status                                                                                                                         |
| ---------------- | -----------: | --------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Windows 10/11    | 20 (minimum) | pnpm 9          | Monorepo build, typecheck, and test previously confirmed by the project maintainer; some POSIX-only adapter tests were skipped |
| Windows 10/11    |           22 | pnpm 9          | Pending                                                                                                                        |
| Windows 10/11    |           24 | pnpm 9          | Pending                                                                                                                        |
| macOS            | 20 (minimum) | pnpm 9          | Pending                                                                                                                        |
| macOS            |           22 | pnpm 9          | Pending                                                                                                                        |
| macOS            |           24 | pnpm 9          | Pending                                                                                                                        |
| Linux            | 20 (minimum) | pnpm 9          | Pending                                                                                                                        |
| Linux            |           22 | pnpm 9          | Pending                                                                                                                        |
| Linux            |           24 | pnpm 9          | Pending                                                                                                                        |

## Automated checks

From the repository root. Build first: package test scripts assume the compiled workspace packages are present, allowing the recursive test run to execute without racing multiple package builds.

```bash
pnpm install
pnpm build
pnpm typecheck
pnpm test
pnpm --filter ucf-vscode typecheck
```

The CLI end-to-end suite creates temporary multi-language and pnpm-workspace projects, configures Java, Ruby, SQL, and Kotlin adapters, and checks discovery from a package subdirectory, ignored paths, and paths containing spaces without requiring those formatter binaries to be installed.

Adapter unit tests use injected mock executables where possible. Real formatter smoke tests remain necessary because mock processes cannot validate third-party CLI exit codes or platform packaging.

## Real formatter smoke tests

Install the tools relevant to the test project, then run:

```bash
ucf doctor
ucf languages
ucf scan .
ucf format .
ucf check . --diff
```

For each installed formatter, include at least one valid file, one empty file, one file requiring formatting, and one path containing spaces. Verify that `check` leaves source files unchanged and `format` changes only files assigned to that adapter.

## External project and workspace checks

1. Install UCF packages in a pnpm workspace and run the CLI from a package subdirectory.
2. Link or install the CLI into a separate fixture project and verify local formatter resolution from that project's root.
3. Run `ucf init`, inspect the generated `.ucfrc.json`, then run `ucf doctor`, `ucf scan`, `ucf format`, and `ucf check`.
4. Package the VS Code extension with `pnpm --filter ucf-vscode package` and install the generated VSIX into a disposable VS Code profile.
5. Verify document formatting, `editor.formatOnSave`, Prettier range formatting, diagnostics, multi-root workspaces, and cleanup of temporary files.

## Packaging

Build and package locally; do not publish a release as part of this validation:

```bash
pnpm --filter ucf-vscode package
```

The CLI and adapter package manifests expose their compiled `dist` entry points. A registry publish is deliberately outside this roadmap step and requires explicit approval.
