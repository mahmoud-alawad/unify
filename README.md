 <div align="center">
  <img src="./assets/unify-logo.svg" alt="Unify logo" width="180" />
  <h1>Unify</h1>
  <p><strong>One formatter interface for every language and project.</strong></p>
</div>

Unify is a language-agnostic formatting tool that brings different formatters together behind one CLI, a shared Core engine, and a Visual Studio Code extension.

It works with existing formatter tools and their native configuration, so you can use one consistent workflow across languages and projects.

## Installation

Download the latest version from the [GitHub Releases](https://github.com/mahmoud-alawad/unify/releases) page. Choose the asset for the component you want to install.

### CLI and Core

1. Open [GitHub Releases](https://github.com/mahmoud-alawad/unify/releases).
2. Download the CLI/Core distribution asset from the latest release.
3. Follow the installation instructions included with that asset.
4. Make sure the installed `unify` command is available in your terminal, then verify it:

```bash
unify --help
```

The CLI uses the Unify Core engine. You do not need to install Core separately when using the bundled CLI distribution.

### Visual Studio Code extension

1. Download the `.vsix` extension asset from the [latest release](https://github.com/mahmoud-alawad/unify/releases).
2. Install it from the command line:

```bash
code --install-extension ./unify-<version>.vsix
```

Alternatively, in VS Code open the Extensions view, select **… → Install from VSIX…**, and choose the downloaded file.

## Quick start

Create a `.unifyrc.json` file in your project root to tell Unify which formatter to use for each language. For example:

```json
{
  "languages": {
    "javascript": { "formatter": "prettier" },
    "typescript": { "formatter": "prettier" },
    "python": { "formatter": "ruff" },
    "php": { "formatter": "php-cs-fixer" }
  },
  "ignore": ["node_modules/**", "vendor/**", "dist/**"]
}
```

Install the formatter tools required by your project, then run:

```bash
unify doctor
unify format .
unify check .
```

Unify does not install formatter tools automatically. Install the tools you use with their respective package managers and make sure they are available to Unify.

## Visual Studio Code settings

To enable Unify as the default formatter and format files on save, you can use the example workspace settings:

[.vscode/settings.example.json](https://github.com/mahmoud-alawad/unify/blob/main/.vscode/settings.example.json)

Review the file and copy the settings you want into your project's `.vscode/settings.json`. Adapt the language selectors and format-on-save behavior to your workflow.

## Requirements

- Node.js 20 or newer.
- The formatter tools required by the languages in your project.
- Visual Studio Code 1.94 or newer, if you use the extension.

## License

MIT
