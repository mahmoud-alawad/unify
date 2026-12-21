# Getting started

This guide walks through installing Unify and running it in a project.

## Requirements

- Node.js 20 or newer.
- The formatter tools required by your project.
- Visual Studio Code 1.94 or newer, if you plan to use the extension.

Unify does not automatically install every formatter. Install the tools you select using their official package managers and make sure they are available to your project or environment.

## Install Unify

Open [GitHub Releases](https://github.com/mahmoud-alawad/unify/releases) and download the distribution asset for the component you want.

### CLI and Core

1. Download the CLI/Core distribution from the latest release.
2. Follow the installation instructions packaged with that release.
3. Ensure the `unify` command is available in your terminal.
4. Verify the installation:

```bash
unify --help
unify --version
```

The CLI uses the Unify Core engine. You do not need a separate Core installation when using the bundled CLI distribution.

### VS Code extension

Download the `.vsix` asset from the [latest release](https://github.com/mahmoud-alawad/unify/releases), then install it:

```bash
code --install-extension ./unify-<version>.vsix
```

You can also install it from the Extensions view using **… → Install from VSIX…**.

See the [VS Code extension guide](/vscode-extension) for configuration details.

## Create a project configuration

From your project root, run:

```bash
unify init
```

To ask Unify to infer a starter configuration from project files and frameworks:

```bash
unify init --autodetect
```

Review the generated `.unifyrc.json` and adjust it to match the formatter tools installed in your project.

## Run Unify

```bash
unify doctor
unify scan .
unify format .
unify check .
```

- `doctor` checks configuration and formatter prerequisites.
- `scan` discovers supported files.
- `format` formats supported files.
- `check` checks whether supported files are already formatted.

Continue with the [CLI reference](/cli) and [configuration guide](/configuration).
