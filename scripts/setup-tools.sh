#!/usr/bin/env bash
# Download a local JDK, ktfmt, google-java-format, Rust (rustfmt), Rufo and Ruff into <repo>/.tools (git-ignored), shared by all examples.
# Downloads are verified against published SHA-256/SHA-1 sums where available.
set -euo pipefail

cd "$(dirname "$0")/.."
JDK_MAJOR="${JDK_MAJOR:-21}"
KTFMT_VERSION="${KTFMT_VERSION:-0.64}"
GJF_VERSION="${GJF_VERSION:-2.0.0}"
RUFO_VERSION="${RUFO_VERSION:-0.18.2}"
RUFF_VERSION="${RUFF_VERSION:-0.14.10}"
TOOLS="$PWD/.tools"

case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) os=linux arch=x64 rust_target=x86_64-unknown-linux-gnu ;;
  Linux-aarch64) os=linux arch=aarch64 rust_target=aarch64-unknown-linux-gnu ;;
  Darwin-x86_64) os=mac arch=x64 rust_target=x86_64-apple-darwin ;;
  Darwin-arm64) os=mac arch=aarch64 rust_target=aarch64-apple-darwin ;;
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

# Ruff is installed into a project-local Python prefix; Python/pip remain prerequisites.
if command -v python3 >/dev/null 2>&1 && python3 -m pip --version >/dev/null 2>&1; then
  if python3 -c 'import sys; exit(0 if sys.version_info >= (3, 7) else 1)'; then
    if [ ! -x "$TOOLS/python/bin/ruff" ]; then
      python3 -m pip install --prefix "$TOOLS/python" "ruff==$RUFF_VERSION"
    fi
    ruff_status="Ruff $RUFF_VERSION installed in $TOOLS/python"
  else
    ruff_status="Python 3.7+ is required for Ruff; skipping examples/python setup."
  fi
else
  ruff_status="Python 3/pip not found (optional): install Python 3.7+ with pip to use examples/python."
fi

# Rufo is a Ruby gem. Keep it project-local; Ruby itself remains a system prerequisite.
if command -v ruby >/dev/null 2>&1 && command -v gem >/dev/null 2>&1; then
  if ruby -e 'require "rubygems"; exit(Gem::Version.new(RUBY_VERSION) >= Gem::Version.new("3.0") ? 0 : 1)'; then
    if [ ! -x "$TOOLS/gems/bin/rufo" ]; then
      GEM_HOME="$TOOLS/gems" GEM_PATH="$TOOLS/gems" \
        gem install --install-dir "$TOOLS/gems" --no-document rufo --version "$RUFO_VERSION"
    fi
    rufo_status="Rufo $RUFO_VERSION installed in $TOOLS/gems"
  else
    rufo_status="Ruby 3.0+ is required for Rufo; skipping examples/ruby setup."
  fi
else
  rufo_status="Ruby/RubyGems not found (optional): install Ruby 3.0+ to use examples/ruby."
fi

cat > "$TOOLS/env.sh" <<ENV
export JAVA_HOME="$TOOLS/jdk"
export PATH="\$JAVA_HOME/bin:\$PATH"
export KTFMT_JAR="$ktfmt_jar"
export GOOGLE_JAVA_FORMAT_JAR="$gjf_jar"
export RUSTUP_HOME="$TOOLS/rustup"
export CARGO_HOME="$TOOLS/cargo"
export PATH="\$CARGO_HOME/bin:\$PATH"
export PATH="$TOOLS/python/bin:$PATH"
export GEM_HOME="$TOOLS/gems"
export GEM_PATH="$TOOLS/gems"
export PATH="\$GEM_HOME/bin:\$PATH"
ENV

# clang-format is an external prerequisite; do not download a compiler or formatter.
if command -v clang-format >/dev/null 2>&1; then
  echo "C/C++ formatter found: $(command -v clang-format)"
else
  echo "clang-format not found (optional): install clang-format to use examples/c."
fi

# gofmt ships with the Go toolchain; do not download or install a second copy.
if command -v gofmt >/dev/null 2>&1; then
  echo "Go formatter found: $(command -v gofmt)"
else
  echo "Go formatter not found (optional): install Go to use examples/go."
fi

echo "$rufo_status"
echo "$ruff_status"
echo "Done. Run: source $TOOLS/env.sh"
