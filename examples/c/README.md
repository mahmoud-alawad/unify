# C example

Formats `.c` and `.h` files with clang-format through Unify's C adapter.

Install clang-format and ensure it is available on your `PATH`. The setup script checks for it but does not download a compiler or formatter, since clang-format packages are distributed differently across operating systems.

From the repository root:

```bash
bash scripts/setup-tools.sh
node packages/cli/dist/index.js check examples/c --diff
node packages/cli/dist/index.js format examples/c
node packages/cli/dist/index.js check examples/c
```

`main.c` is intentionally unformatted so the first `check --diff` demonstrates the changes Unify delegates to clang-format.
