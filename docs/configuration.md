# Configuration

Unify reads project configuration from `.unifyrc.json` in the working project.

## Create a configuration

Generate a starter file:

```bash
unify init
```

Or let Unify inspect project files and frameworks:

```bash
unify init --autodetect
```

## Example

```json
{
  "languages": {
    "javascript": { "formatter": "prettier" },
    "typescript": { "formatter": "prettier" },
    "python": { "formatter": "ruff" },
    "php": { "formatter": "php-cs-fixer" }
  },
  "ignore": [
    "node_modules/**",
    "vendor/**",
    "dist/**"
  ]
}
```

The `languages` object maps language identifiers to formatter rules. The `ignore` array lists file patterns that should be excluded from processing.

The formatter names in this example are illustrative: use adapters and formatter executables available in your Unify installation.

## Inspect and validate

Print the active configuration:

```bash
unify config
```

Validate it:

```bash
unify config validate
```

Check whether configured formatter tools and prerequisites are available:

```bash
unify doctor
```

## Formatter installation

Unify coordinates formatter tools; it does not silently install them. Install each required formatter using its supported package manager or the formatter's official instructions. Make sure the executable and any required plugins are accessible to the project.

See the [CLI reference](/cli) for all available commands and options.
