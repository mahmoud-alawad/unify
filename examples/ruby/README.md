# Ruby example

Formats `.rb`, `.rake` and `.gemspec` files with Rufo through Unify's Ruby adapter.

Ruby 3.0+ is a prerequisite (Rufo's minimum supported version). The setup script installs the Rufo gem into the repository's ignored `.tools/gems` directory, without modifying the global gem installation.

From the repository root:

```bash
bash scripts/setup-tools.sh
source .tools/env.sh
node packages/cli/dist/index.js check examples/ruby --diff
node packages/cli/dist/index.js format examples/ruby
node packages/cli/dist/index.js check examples/ruby
```

`main.rb` is intentionally unformatted so the first `check --diff` demonstrates the changes Unify delegates to Rufo.
