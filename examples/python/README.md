# Python example

Formats `.py` and `.pyi` files with Ruff through Unify's Python adapter.

Python 3.7+ and pip are required by the setup script. It installs the pinned Ruff version into the repository's ignored `.tools/python` directory, without modifying the global Python environment.

From the repository root:

```bash
bash scripts/setup-tools.sh
source .tools/env.sh
node packages/cli/dist/index.js check examples/python --diff
node packages/cli/dist/index.js format examples/python
node packages/cli/dist/index.js check examples/python
```

`main.py` is intentionally unformatted so the first `check --diff` demonstrates the changes Unify delegates to Ruff.
