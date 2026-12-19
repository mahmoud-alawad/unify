# Rust example

Formats `.rs` files with rustfmt, configured by `rustfmt.toml`.

From the repository root:

```bash
bash scripts/setup-tools.sh   # downloads a minimal Rust toolchain with rustfmt into <repo>/.tools
source .tools/env.sh          # sets RUSTUP_HOME, CARGO_HOME and PATH for this shell
node packages/cli/dist/index.js check examples/rust --diff
```

Unify runs `$CARGO_HOME/bin/rustfmt` when `CARGO_HOME` is set, which is how the VS Code extension finds
the local toolchain (`unify.environment` in `.vscode/settings.json`). `src/main.rs` is intentionally unformatted.
