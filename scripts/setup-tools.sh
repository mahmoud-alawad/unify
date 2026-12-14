#!/usr/bin/env bash
# Download a local JDK, ktfmt, google-java-format, Rust (rustfmt), Rufo (via JRuby), Ruff and Go (gofmt) into <repo>/.tools (git-ignored), shared by all examples.
# Downloads are verified against published SHA-256/SHA-1 sums where available.
set -euo pipefail

cd "$(dirname "$0")/.."
JDK_MAJOR="${JDK_MAJOR:-21}"
KTFMT_VERSION="${KTFMT_VERSION:-0.64}"
GJF_VERSION="${GJF_VERSION:-2.0.0}"
RUFO_VERSION="${RUFO_VERSION:-0.18.2}"
RUFF_VERSION="${RUFF_VERSION:-0.14.10}"
JRUBY_VERSION="${JRUBY_VERSION:-9.4.14.0}"
GO_VERSION="${GO_VERSION:-1.24.6}"
TOOLS="$PWD/.tools"

case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) os=linux arch=x64 go_target=linux-amd64 rust_target=x86_64-unknown-linux-gnu ;;
  Linux-aarch64) os=linux arch=aarch64 go_target=linux-arm64 rust_target=aarch64-unknown-linux-gnu ;;
  Darwin-x86_64) os=mac arch=x64 go_target=darwin-amd64 rust_target=x86_64-apple-darwin ;;
  Darwin-arm64) os=mac arch=aarch64 go_target=darwin-arm64 rust_target=aarch64-apple-darwin ;;
  *) echo "Unsupported platform: $(uname -s)-$(uname -m)" >&2; exit 1 ;;
esac

mkdir -p "$TOOLS"

if [ ! -d "$TOOLS/jdk" ]; then
  base="https://api.adoptium.net/v3/binary/latest/$JDK_MAJOR/ga/$os/$arch/jdk/hotspot/normal/eclipse"
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT
  curl -fsSL -o "$tmp/jdk.tar.gz" "$base"
  # The Adoptium API redirects to the GitHub release asset, which has a published .sha256.txt next to it.
  asset="$(curl -fsSI "$base" | awk 'tolower($1)=="location:"{print $2}' | tr -d '\r')"
  sum="$(curl -fsSL "$asset.sha256.txt" | cut -d' ' -f1)"
  echo "$sum  $tmp/jdk.tar.gz" | sha256sum -c - 2>/dev/null || echo "$sum  $tmp/jdk.tar.gz" | shasum -a 256 -c -
  mkdir "$TOOLS/jdk"
  tar -xzf "$tmp/jdk.tar.gz" -C "$TOOLS/jdk" --strip-components=1
fi

# Download a Maven Central jar into $TOOLS and verify its published SHA-1.
fetch_jar() {
  local group_path="$1" artifact="$2" version="$3" classifier="$4"
  local jar="$artifact-$version-$classifier.jar"
  local url="https://repo1.maven.org/maven2/$group_path/$artifact/$version/$jar"
  if [ ! -f "$TOOLS/$jar" ]; then
    curl -fsSL -o "$TOOLS/$jar" "$url"
    local sum
    sum="$(curl -fsSL "$url.sha1")"
    echo "$sum  $TOOLS/$jar" | sha1sum -c - 2>/dev/null || echo "$sum  $TOOLS/$jar" | shasum -a 1 -c -
  fi
  JAR_PATH="$TOOLS/$jar"
}

fetch_jar com/facebook ktfmt "$KTFMT_VERSION" with-dependencies
ktfmt_jar="$JAR_PATH"
fetch_jar com/google/googlejavaformat google-java-format "$GJF_VERSION" all-deps
gjf_jar="$JAR_PATH"

# Rust: rustup-init installs a minimal stable toolchain with rustfmt, fully inside $TOOLS.
if [ ! -x "$TOOLS/cargo/bin/rustfmt" ]; then
  rust_tmp="$(mktemp -d)"
  rustup_url="https://static.rust-lang.org/rustup/dist/$rust_target/rustup-init"
  curl -fsSL -o "$rust_tmp/rustup-init" "$rustup_url"
  sum="$(curl -fsSL "$rustup_url.sha256" | cut -d' ' -f1)"
  echo "$sum  $rust_tmp/rustup-init" | sha256sum -c - 2>/dev/null || echo "$sum  $rust_tmp/rustup-init" | shasum -a 256 -c -
  chmod +x "$rust_tmp/rustup-init"
  RUSTUP_HOME="$TOOLS/rustup" CARGO_HOME="$TOOLS/cargo" \
    "$rust_tmp/rustup-init" -y --no-modify-path --profile minimal -c rustfmt --default-toolchain "${RUST_TOOLCHAIN:-stable}"
  rm -rf "$rust_tmp"
fi

# Ruff ships as a standalone binary; no Python/pip needed. Verified against the published SHA-256.
if [ ! -x "$TOOLS/ruff/ruff" ]; then
  ruff_tmp="$(mktemp -d)"
  ruff_asset="ruff-$rust_target.tar.gz"
  ruff_url="https://github.com/astral-sh/ruff/releases/download/$RUFF_VERSION/$ruff_asset"
  curl -fsSL -o "$ruff_tmp/$ruff_asset" "$ruff_url"
  sum="$(curl -fsSL "$ruff_url.sha256" | cut -d' ' -f1)"
  echo "$sum  $ruff_tmp/$ruff_asset" | sha256sum -c - 2>/dev/null || echo "$sum  $ruff_tmp/$ruff_asset" | shasum -a 256 -c -
  mkdir -p "$TOOLS/ruff"
  tar -xzf "$ruff_tmp/$ruff_asset" -C "$TOOLS/ruff" --strip-components=1
  rm -rf "$ruff_tmp"
fi
ruff_status="Ruff $RUFF_VERSION installed in $TOOLS/ruff"

# Rufo runs on JRuby (a single jar on the local JDK), so no system Ruby is needed.
jruby_jar="$TOOLS/jruby-complete-$JRUBY_VERSION.jar"
if [ ! -f "$jruby_jar" ]; then
  url="https://repo1.maven.org/maven2/org/jruby/jruby-complete/$JRUBY_VERSION/jruby-complete-$JRUBY_VERSION.jar"
  curl -fsSL -o "$jruby_jar" "$url"
  sum="$(curl -fsSL "$url.sha1")"
  echo "$sum  $jruby_jar" | sha1sum -c - 2>/dev/null || echo "$sum  $jruby_jar" | shasum -a 1 -c -
fi
if [ ! -d "$TOOLS/gems/gems/rufo-$RUFO_VERSION" ]; then
  GEM_HOME="$TOOLS/gems" GEM_PATH="$TOOLS/gems" JAVA_HOME="$TOOLS/jdk" \
    "$TOOLS/jdk/bin/java" -jar "$jruby_jar" -S gem install --no-document rufo --version "$RUFO_VERSION"
fi
mkdir -p "$TOOLS/bin"
cat > "$TOOLS/bin/rufo" <<WRAP
#!/usr/bin/env bash
export GEM_HOME="$TOOLS/gems" GEM_PATH="$TOOLS/gems"
exec "$TOOLS/jdk/bin/java" -jar "$jruby_jar" "$TOOLS/gems/bin/rufo" "\$@"
WRAP
chmod +x "$TOOLS/bin/rufo"
rufo_status="Rufo $RUFO_VERSION installed in $TOOLS/gems (via JRuby $JRUBY_VERSION)"

cat > "$TOOLS/env.sh" <<ENV
export JAVA_HOME="$TOOLS/jdk"
export PATH="\$JAVA_HOME/bin:\$PATH"
export KTFMT_JAR="$ktfmt_jar"
export GOOGLE_JAVA_FORMAT_JAR="$gjf_jar"
export RUSTUP_HOME="$TOOLS/rustup"
export CARGO_HOME="$TOOLS/cargo"
export PATH="\$CARGO_HOME/bin:\$PATH"
export PATH="$TOOLS/ruff:\$PATH"
export PATH="$TOOLS/bin:\$PATH"
export PATH="$TOOLS/go/bin:\$PATH"
ENV

# clang-format is an external prerequisite; do not download a compiler or formatter.
if command -v clang-format >/dev/null 2>&1; then
  echo "C/C++ formatter found: $(command -v clang-format)"
else
  echo "clang-format not found (optional): install clang-format to use examples/c."
fi

# Go toolchain (provides gofmt), kept inside $TOOLS and verified against the published SHA-256.
if [ ! -x "$TOOLS/go/bin/gofmt" ]; then
  go_tmp="$(mktemp -d)"
  go_asset="go$GO_VERSION.$go_target.tar.gz"
  go_url="https://dl.google.com/go/$go_asset"
  curl -fsSL -o "$go_tmp/$go_asset" "$go_url"
  sum="$(curl -fsSL "$go_url.sha256" | cut -d' ' -f1)"
  echo "$sum  $go_tmp/$go_asset" | sha256sum -c - 2>/dev/null || echo "$sum  $go_tmp/$go_asset" | shasum -a 256 -c -
  mkdir -p "$TOOLS/go"
  tar -xzf "$go_tmp/$go_asset" -C "$TOOLS/go" --strip-components=1
  rm -rf "$go_tmp"
fi

echo "$rufo_status"
echo "$ruff_status"
echo "Done. Run: source $TOOLS/env.sh"
