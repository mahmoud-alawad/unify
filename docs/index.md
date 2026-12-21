---
layout: home

hero:
  name: Unify
  text: One formatter interface for every language and project.
  tagline: Bring your existing formatters together behind one consistent workflow.
  actions:
    - theme: brand
      text: Get started
      link: /getting-started
    - theme: alt
      text: View on GitHub
      link: https://github.com/mahmoud-alawad/unify

features:
  - title: One workflow
    details: Run formatting and formatting checks across supported languages from a single CLI.
  - title: Your formatters
    details: Integrate existing formatter tools and keep using their native configuration.
  - title: Editor integration
    details: Use Unify from the command line or through the Visual Studio Code extension.
---

## What is Unify?

Unify is a language-agnostic formatting tool built around three parts:

- **CLI** — commands for initializing configuration, discovering files, formatting, checking, and diagnosing formatter availability.
- **Core** — shared engine for configuration loading, file resolution, adapter selection, and formatter execution.
- **VS Code extension** — editor integration for using Unify in your development workflow.

Unify coordinates formatter tools; it does not replace them. Install the formatter tools your project needs and configure Unify to call them.

## Quick example

Create a `.unifyrc.json` file in your project root:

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

Then run:

```bash
unify doctor
unify format .
unify check .
```

[Read the getting started guide](/getting-started) for installation and setup.
