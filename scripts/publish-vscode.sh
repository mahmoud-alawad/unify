#!/usr/bin/env bash
set -Eeuo pipefail

# Publish the VS Code extension to the Visual Studio Marketplace.
# Run from any directory: bash scripts/publish-vscode.sh
#
# Required environment variable:
#   VSCE_PAT - Visual Studio Marketplace Personal Access Token

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

log() {
  printf '\n[unify-release] %s\n' "$*"
}

fail() {
  printf '\n[unify-release] ERROR: %s\n' "$*" >&2
  exit 1
}

command -v pnpm >/dev/null 2>&1 || fail "pnpm is required. Install pnpm 9+ first."

if [[ -z "${VSCE_PAT:-}" ]]; then
  fail "VSCE_PAT is not set. Export your Visual Studio Marketplace token before publishing."
fi

if [[ ! -f "pnpm-lock.yaml" ]]; then
  fail "Run this script from a valid Unify repository checkout."
fi

log "Installing dependencies"
pnpm install --frozen-lockfile

log "Running typecheck"
pnpm typecheck

log "Running tests"
pnpm test

log "Building workspace"
pnpm build

log "Publishing VS Code extension to the Marketplace"
# vsce runs the package's vscode:prepublish script before publishing.
pnpm --filter vscode exec vsce publish

log "Publication command completed."
