# Visual Studio Code extension

The Unify VS Code extension brings the Unify formatting workflow into the editor.

## Requirements

- Visual Studio Code 1.94 or newer.
- A working Unify CLI installation.
- The formatter tools configured by your project.

## Install from a VSIX

1. Download the VS Code `.vsix` asset from [GitHub Releases](https://github.com/mahmoud-alawad/unify/releases).
2. Install it from a terminal:

```bash
code --install-extension ./unify-<version>.vsix
```

Or open the Extensions view in VS Code, select **… → Install from VSIX…**, and choose the downloaded file.

## Workspace settings

The repository includes an example settings file:

[.vscode/settings.example.json](https://github.com/mahmoud-alawad/unify/blob/main/.vscode/settings.example.json)

Review it and copy the settings you need into your workspace's `.vscode/settings.json`. Adapt language selectors and format-on-save behavior to your workflow.

## Troubleshooting

If formatting does not run:

1. Verify that the `unify` command works in the same environment used by VS Code.
2. Run `unify doctor` from the project root.
3. Check that the project contains a valid `.unifyrc.json`.
4. Confirm that the formatter tools selected in the configuration are installed and accessible.

See [Troubleshooting](/troubleshooting) for more checks.
