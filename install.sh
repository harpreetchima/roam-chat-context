#!/usr/bin/env bash
# Installs from this checkout. Never run as root or pipe a remote script to bash.
set -euo pipefail
umask 077
cd "$(dirname "$(realpath "$0")")"
if [[ $OSTYPE == darwin* ]]; then source updates/mac.sh install "$@"; fi
source updates/units.sh

mode=install
schedule=()
case "${1:-}" in
  --help|-h)
    cat <<'HELP'
./install.sh --check          Check host prerequisites without installing anything
./install.sh --prepare-only   Install locked build tools and test the installed nightly
./install.sh                  Build and enable the helper, preserving the timer setting
./install.sh --daily [HH:MM]  Also enable daily updates (default 03:00, local time)
HELP
    exit ;;
  --check|--prepare-only) mode=$1; shift ;;
  --daily)
    shift
    schedule=(install)
    if (( $# )); then valid_time "$1"; schedule+=("$1"); shift; fi ;;
esac
(( $# == 0 )) || fail 'Invalid arguments. Run ./install.sh --help'
(( EUID != 0 )) || fail 'Run as your desktop user, without sudo.'
[[ $(uname -sm) == 'Linux x86_64' ]] || fail 'This release requires Linux x86-64.'
missing=()
for tool in flock git t3 npm node bsdtar bwrap Xvfb secret-tool zenity systemctl systemd-analyze; do
  if ! command -v "$tool" >/dev/null; then missing+=("$tool"); fi
done
(( ${#missing[@]} == 0 )) || fail "Install these prerequisites first: ${missing[*]}. See README.md."
/usr/bin/python3 -IB -c 'import sys,yaml; sys.exit(sys.version_info < (3,11))' ||
  fail 'Install system Python 3.11+ and PyYAML.'
node -e 'process.exit(Number(process.versions.node.split(".")[0]) < 24 ? 1 : 0)' ||
  fail 'Install Node.js 24 or newer.'
unit_paths
available "$helper" "$updater.timer" "$updater.service"
version=$(t3 --version)
[[ $version =~ ^t3\ (v[0-9]+\.[0-9]+\.[0-9]+-nightly\.[0-9]{8}\.[0-9]+)$ ]] ||
  fail 'Expected the official T3 Code nightly desktop CLI. Check t3 --version.'
tag=${BASH_REMATCH[1]}
cache="${XDG_CACHE_HOME:-$HOME/.cache}/roam-chat-context-updater"
state="${XDG_STATE_HOME:-$HOME/.local/state}/roam-chat-context-updater"
[[ -s /etc/ssl/certs/ca-certificates.crt ]] || fail 'Install ca-certificates.'
probe=$(mktemp -d)
trap 'rmdir "$probe"' EXIT
./updates/sandbox.sh probe "$probe" || fail 'Isolated build probe failed. See README.md.'
if [[ ! -f "$dir/$helper" ]] || ! systemctl --user is-active --quiet "$helper"; then
  /usr/bin/python3 -IB -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",39548))' ||
    fail 'Local port 39548 is in use. Resolve the conflict before activation.'
fi
printf 'Prerequisites verified for %s\n' "$tag"
if [[ $mode == --check ]]; then exit 0; fi
if [[ $mode == --prepare-only ]]; then
  [[ ! -e "$state/automatic" ]] || fail 'Use a fresh account for preparation or run ./nightly.sh manual first.'
else
  : "${XDG_RUNTIME_DIR:?Sign into a desktop session first}"
  systemctl --user show-environment >/dev/null || fail 'No user service manager.'
fi
mkdir -p "$cache" "$state"
exec 8>"$state/install.lock"
flock -n 8 || fail 'Another installation is running.'
npm ci --include=dev --include=optional --ignore-scripts --no-fund --no-audit
[[ -x node_modules/@pnpm/exe.linux-x64/pnpm ]] || fail 'Missing locked Linux pnpm binary.'
PLAYWRIGHT_BROWSERS_PATH="$cache/browsers" node node_modules/playwright-core/cli.js install --only-shell chromium

if [[ $mode == --prepare-only ]]; then
  ./nightly.sh stage "$tag"
  ./nightly.sh verify "$tag"
  printf 'Prepared only. No services or timer were changed.\n'
  exit 0
fi
./nightly.sh prepare "$tag"
./nightly.sh auto
./roam.sh install
if (( ${#schedule[@]} )); then ./nightly.sh "${schedule[@]}"; fi
printf '%s\n' 'Open Settings → Roam Research → Connect this device. For manual pairing, use ./roam.sh connect.'
