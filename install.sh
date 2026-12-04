#!/bin/sh
set -eu

REPO="jrobinsonc/db-snapshots"
TMP_DIR=""
STAGED_BINARY=""

cleanup() {
  if [ -n "$STAGED_BINARY" ]; then
    rm -f "$STAGED_BINARY"
  fi
  if [ -n "$TMP_DIR" ]; then
    rm -rf "$TMP_DIR"
  fi
}

usage() {
  cat <<'EOF'
Install the dbs binary for your platform.

Usage:
  install.sh [version] [--install-dir <dir>]

Options:
  --install-dir <dir>   Install dbs into <dir> (default: ~/.local/bin)
  -h, --help            Show this help message

Environment:
  DBS_INSTALL_DIR       Override the default install directory (overridden by --install-dir)
EOF
}

die() {
  printf 'Error: %s\n' "$1" >&2
  exit 1
}

detect_target() {
  raw_os=$(uname -s)
  raw_arch=$(uname -m)

  case "$raw_os" in
    Linux) os="linux" ;;
    Darwin) os="darwin" ;;
    *) os="" ;;
  esac

  case "$raw_arch" in
    x86_64|amd64) arch="x64" ;;
    aarch64|arm64) arch="arm64" ;;
    *) arch="" ;;
  esac

  if [ -z "$os" ] || [ -z "$arch" ]; then
    printf 'Error: Unsupported platform: %s/%s.\n' "$raw_os" "$raw_arch" >&2
    printf 'Prebuilt binaries are available for linux-x64, linux-arm64, darwin-x64 and darwin-arm64.\n' >&2
    printf 'To build from source instead, see https://github.com/%s#build-from-source\n' "$REPO" >&2
    exit 1
  fi

  printf '%s-%s' "$os" "$arch"
}

download() {
  url=$1
  dest=$2
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL -o "$dest" "$url"
  elif command -v wget >/dev/null 2>&1; then
    wget -qO "$dest" "$url"
  else
    die "Neither curl nor wget is available to download files."
  fi
}

compute_sha256() {
  file=$1
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$file" | awk '{ print $1 }'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$file" | awk '{ print $1 }'
  elif command -v openssl >/dev/null 2>&1; then
    openssl dgst -sha256 "$file" | awk '{ print $NF }'
  else
    die "No SHA-256 tool found (expected sha256sum, shasum, or openssl)."
  fi
}

warn_if_not_on_path() {
  dir=$1
  case ":${PATH:-}:" in
    *":${dir}:"*|*":${dir}/:"*)
      return 0
      ;;
  esac

  printf '\nWarning: %s is not on your PATH.\n' "$dir" >&2
  printf 'Add it to your shell profile:\n' >&2
  printf '  export PATH="%s:$PATH"\n' "$dir" >&2
}

main() {
  version=""
  install_dir="${DBS_INSTALL_DIR:-}"

  while [ $# -gt 0 ]; do
    case "$1" in
      -h|--help)
        usage
        exit 0
        ;;
      --install-dir)
        if [ $# -lt 2 ] || [ -z "$2" ]; then
          die "--install-dir requires a directory path."
        fi
        install_dir=$2
        shift 2
        ;;
      --install-dir=*)
        install_dir=${1#*=}
        if [ -z "$install_dir" ]; then
          die "--install-dir requires a directory path."
        fi
        shift
        ;;
      -*)
        die "Unknown option: $1"
        ;;
      *)
        if [ -n "$version" ]; then
          die "Unexpected argument: $1"
        fi
        version=$1
        shift
        ;;
    esac
  done

  if [ -z "$install_dir" ]; then
    if [ -z "${HOME:-}" ]; then
      die "HOME is not set. Specify an install directory with --install-dir or DBS_INSTALL_DIR."
    fi
    install_dir="${HOME}/.local/bin"
  fi

  while [ "$install_dir" != "/" ] && [ "${install_dir%/}" != "$install_dir" ]; do
    install_dir="${install_dir%/}"
  done

  target=$(detect_target)
  asset="dbs-${target}"

  if [ -n "$version" ]; then
    case "$version" in
      v*) ;;
      *) version="v${version}" ;;
    esac
    base_url="https://github.com/${REPO}/releases/download/${version}"
  else
    base_url="https://github.com/${REPO}/releases/latest/download"
  fi

  TMP_DIR=$(mktemp -d)
  trap cleanup EXIT
  trap 'cleanup; exit 1' INT TERM

  binary_tmp="${TMP_DIR}/${asset}"
  checksums_tmp="${TMP_DIR}/checksums.txt"

  download "${base_url}/checksums.txt" "$checksums_tmp"

  expected=$(awk -v file="$asset" '$2 == file || $2 == "*" file { print $1; exit }' "$checksums_tmp")
  if [ -z "$expected" ]; then
    die "Checksum for ${asset} not found in checksums.txt."
  fi

  download "${base_url}/${asset}" "$binary_tmp"

  actual=$(compute_sha256 "$binary_tmp")
  if [ "$actual" != "$expected" ]; then
    die "Checksum verification failed for ${asset} (expected ${expected}, got ${actual})."
  fi

  mkdir -p "$install_dir"
  STAGED_BINARY="${install_dir}/.dbs.tmp.$$"
  cp "$binary_tmp" "$STAGED_BINARY"
  chmod +x "$STAGED_BINARY"
  mv -f "$STAGED_BINARY" "${install_dir}/dbs"
  STAGED_BINARY=""

  printf 'Installed dbs to %s/dbs\n' "$install_dir"
  warn_if_not_on_path "$install_dir"
}

main "$@"
