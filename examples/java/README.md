# Java example

Formats `.java` files with google-java-format (needs a JDK; recent versions need JDK 17+).

From the repository root:

```bash
bash scripts/setup-tools.sh   # downloads a JDK, ktfmt and google-java-format into <repo>/.tools
source .tools/env.sh          # sets JAVA_HOME, PATH and GOOGLE_JAVA_FORMAT_JAR for this shell
node packages/cli/dist/index.js check examples/java --diff
```

In VS Code, `unify.environment` in the repository's `.vscode/settings.json` provides the same variables.
`src/main/java/demo/Main.java` is intentionally unformatted.
