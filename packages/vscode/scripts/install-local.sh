#!/usr/bin/env bash
# Build the extension and copy it into the VS Code extensions directory.
# Override the target with EXT_DIR=/path ./scripts/install-local.sh
set -euo pipefail

cd "$(dirname "$0")/.."
EXT_DIR="${EXT_DIR:-$HOME/.vscode/extensions}"

pnpm build

id=$(node -p "const p=require('./package.json'); p.publisher + '.' + p.name")
version=$(node -p "require('./package.json').version")
target="$EXT_DIR/$id-$version"

rm -rf "$EXT_DIR/$id"-*
mkdir -p "$target"
cp -r package.json language-configuration.json dist media syntaxes "$target/"

echo "Installed to $target. Reload VS Code window to apply."
