# Troubleshooting

## `Formatter "<name>" is not available`

Install the formatter with its native package manager and ensure the executable (project-local, or global for PHP tools) is visible from the project root. Run:

```bash
unify doctor
unify doctor --json
```

The diagnostic report lists configured formatters, availability, detected versions, and required Prettier plugins.

## Unknown formatter mapping

Check the spelling of `languages.<language>.formatter` in `.unifyrc.json`. The formatter name must match an adapter registered by the CLI. Use `unify languages` to see bundled adapter names.

## Multiple adapters support the same file

Set an explicit mapping for that language. Unify intentionally reports a conflict instead of choosing one formatter based on registration order.

## Prettier cannot parse SVG, Twig, or Blade

Install the matching optional plugin in the project and ensure it is available from the same package root as Prettier. Use `unify doctor` to see which plugins are missing and whether the active config requires them.

## PHP-CS-Fixer does not start on Windows

Ensure PHP is installed and available as `php`, and install PHP-CS-Fixer in the project with Composer. The adapter expects the Composer proxy under `vendor/bin/php-cs-fixer`.

## SQLFluff, Rufo, or ktfmt check seems slower

These adapters create a temporary sibling copy so they can compare formatted output without changing the original file. The temporary directory is removed after each file.

## Paths containing spaces

Unify passes paths as individual process arguments with `shell: false`. Do not add quotes around file paths in `.unifyrc.json`; quote paths only when typing them into your own terminal.

## Check differences

Use `unify check . --diff`. Some formatters return native diff text; others are compared against formatted output. A formatter may report a file as needing formatting without providing a diff if its CLI does not expose formatted text.

## VS Code

Set `editor.formatOnSave` to `true` to use the registered document formatting provider on save. Select **Unify** as the document formatter if VS Code asks which formatter to use. The status bar shows the selected formatter. Use **Unify: Show Diagnostics** to open the extension output channel.

If the extension reports a missing formatter, install that formatter in the workspace environment and reload the editor window.
