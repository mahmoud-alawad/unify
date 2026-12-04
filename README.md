 <div align="center">
  <img src="./assets/ucf-logo.svg" alt="UCF — Universal Code Formatter" width="180" />
  <h1>Universal Code Formatter</h1>
  <p><strong>One formatter interface for every language and project.</strong></p>
</div>

UCF is a language-agnostic formatting orchestrator. It detects files, resolves a configured formatter adapter, and runs the underlying tool without reimplementing its formatting rules.

## Project goals

- One CLI and configuration for multi-language repositories.
- Pluggable adapters for existing formatters (Prettier, PHP-CS-Fixer, Ruff, gofmt, rustfmt, and more).
- Safe execution of external tools without shell interpolation.
- Workspace scanning with ignore patterns.
- Editor integrations built on top of the same core engine.

## Status

Early development. The initial foundation provides the core adapter contract, registry, file scanner, and CLI entry point. Formatter adapters and editor integrations will be added incrementally.

## Quick start

Requirements: Node.js 20+ and pnpm 9+.

```bash
pnpm install
pnpm build
pnpm --filter @ucf/cli dev -- --help
```

## Workspace layout

- `packages/core` — language detection, scanning, adapter registry, and execution contracts.
- `packages/cli` — command-line interface built on the core.
- `packages/adapters/*` — integrations with external formatter tools (planned).

## Configuration

Create `.ucfrc.json` in the project root:

```json
{
  "languages": {
    "javascript": { "formatter": "prettier" },
    "typescript": { "formatter": "prettier" },
    "php": { "formatter": "php-cs-fixer" }
  },
  "ignore": ["node_modules/**", "vendor/**", "dist/**"]
}
```

## Design principles

1. UCF orchestrates formatters; it does not replace them.
2. Formatter execution is explicit and configurable.
3. Missing tools produce actionable diagnostics; UCF does not silently install tools.
4. File paths and arguments are passed to child processes without invoking a shell.
5. The core stays independent of any specific editor or build tool.

## License

MIT
