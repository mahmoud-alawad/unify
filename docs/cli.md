# CLI reference

Unify provides one command-line interface for common formatting tasks.

## Usage

```text
unify <command> [path] [options]
```

## Commands

| Command | Description |
| --- | --- |
| `unify init` | Create a `.unifyrc.json` configuration file. |
| `unify init --autodetect` | Create a starter configuration inferred from project files and frameworks. |
| `unify list` | List registered formatter adapters. |
| `unify languages` | List languages and file types supported by adapters. |
| `unify config` | Show the active configuration, or the default configuration when no file is found. |
| `unify config validate` | Load and validate the active configuration. |
| `unify scan [path]` | Detect supported files in a workspace. |
| `unify format [path]` | Format supported files in a workspace. |
| `unify check [path]` | Check whether supported files are formatted. |
| `unify install <tool>` | Install a supported formatter after confirmation. |
| `unify doctor` | Check runtime prerequisites and formatter availability. |
| `unify --version` | Print the CLI version. |
| `unify --help` | Print command help. |

When a path is omitted from `scan`, `format`, or `check`, Unify uses the current directory.

## Options

| Option | Description |
| --- | --- |
| `--diff` | Show formatting differences. Applies to `check`. |
| `--concurrency N` | Run up to N formatter groups concurrently. Accepted range: 1–32. |
| `--progress` | Show formatter progress on stderr. |
| `--json` | Print machine-readable JSON output. |

## Examples

Format the current project:

```bash
unify format .
```

Check formatting and print differences:

```bash
unify check . --diff
```

Run formatter groups with limited concurrency:

```bash
unify format . --concurrency 4 --progress
```

Get machine-readable output:

```bash
unify check . --json
```

## Installing formatter tools

The `install` command currently supports selected tools, including Prettier and PHP-CS-Fixer:

```bash
unify install prettier
unify install php-cs-fixer
```

Unify asks for confirmation before running the package manager. In automation, `--yes` explicitly approves the installation:

```bash
unify install prettier --yes
```

For other formatter tools, use their official installation instructions. Availability can be checked with `unify doctor`.
