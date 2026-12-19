# Go example

Formats `.go` files with the Go toolchain's built-in `gofmt`.

Install Go and ensure both `go` and `gofmt` are available on your `PATH`. Unlike the Java and Rust examples, this example does not need a separately downloaded formatter or any extra setup from `scripts/setup-tools.sh`.

From the repository root:

```bash
bash scripts/setup-tools.sh   # sets up the shared Java and Rust tools; checks for gofmt if Go is installed
node packages/cli/dist/index.js check examples/go --diff
node packages/cli/dist/index.js format examples/go
node packages/cli/dist/index.js check examples/go
```

`main.go` is intentionally unformatted so the first `check --diff` demonstrates the changes Unify delegates to `gofmt`.
