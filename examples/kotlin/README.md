# Kotlin example

Formats `.kt` / `.kts` files with ktfmt (needs a JDK 11+).

## Setup (no system-wide install)

From the repository root:

```bash
bash scripts/setup-tools.sh   # downloads a JDK and ktfmt into <repo>/.tools (git-ignored, checksum-verified)
source .tools/env.sh          # sets JAVA_HOME, PATH and KTFMT_JAR for this shell
node packages/cli/dist/index.js check examples/kotlin --diff
```

The `.tools` directory is shared by all examples. Override versions with `JDK_MAJOR=17`,
`KTFMT_VERSION=...` or `GJF_VERSION=...`. If you already have ktfmt, put it on `PATH` or set `KTFMT_JAR` yourself.

`.editorconfig` sets `indent_size` and `max_line_length`, which ktfmt reads. The Kotlin sources are
intentionally unformatted.
