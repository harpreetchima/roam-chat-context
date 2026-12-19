#!/usr/bin/env bash
# Local helper. Credentials never appear in the unit, command arguments or output.
set -euo pipefail
umask 077
cd "$(dirname "$(realpath "$0")")"
if [[ $OSTYPE == darwin* ]]; then source updates/mac.sh roam "$@"; fi
source updates/units.sh
unit=$helper
runtime="${XDG_RUNTIME_DIR:?Run as your desktop user}/roam-chat-context"
state="${XDG_STATE_HOME:-$HOME/.local/state}/roam-chat-context"
managed="${XDG_DATA_HOME:-$HOME/.local/share}/roam-chat-context-frontend"
ensure_build() {
  local version
  version=$(t3 --version)
  ./nightly.sh verify-live "${version#t3 }" >/dev/null || fail 'Prepare the matching desktop frontend first.'
}
ready() {
  for ((i=0;i<60;i++)); do
    if [[ -s "$runtime/ready" ]] && systemctl --user is-active --quiet "$unit"; then return; fi
    sleep .1
  done
  fail "Helper unavailable. Check systemctl --user status $unit and port 39548."
}
case "${1:-status}" in
  install)
    available "$unit"
    unit_paths
    ensure_build
    command -v secret-tool >/dev/null
    node --input-type=module -e 'await import("jose")'
    mkdir -p "$dir"
    tmp=$(mktemp -d "$dir/.roam-helper-XXXXXX")
    trap 'rm -f "$tmp/$unit"; rmdir "$tmp"' EXIT
    cat > "$tmp/$unit" <<UNIT
$mark
[Unit]
Description=Roam Chat Context desktop helper
After=graphical-session-pre.target
[Service]
Type=exec
WorkingDirectory=$PWD
ExecStart=$node_bin $PWD/helper/service.ts
Restart=on-failure
RestartSec=5
RuntimeDirectory=roam-chat-context
RuntimeDirectoryMode=0700
UMask=0077
LimitCORE=0
NoNewPrivileges=yes
[Install]
WantedBy=default.target
UNIT
    systemd-analyze --user verify "$tmp/$unit"
    mv -T "$tmp/$unit" "$dir/$unit"
    systemctl --user daemon-reload
    systemctl --user enable "$unit"
    systemctl --user restart "$unit"
    ready
    printf 'Select this folder in View → Use Custom Frontend…\n%s\n' "$managed"
    ;;
  connect)
    owned "$unit"
    ensure_build
    systemctl --user start "$unit"
    ready
    rm -f "$runtime/authorize"
    systemctl --user kill --kill-whom=main --signal=USR1 "$unit"
    for ((i=0;i<50;i++));do [[ -s "$runtime/authorize" ]] && break; sleep .1; done
    [[ -s "$runtime/authorize" ]] || fail 'Authorization code unavailable.'
    zenity --text-info --title="Authorize Roam Chat Context" --width=650 --height=230 --ok-label=Done < <(
      printf 'Open Settings → Roam Research. Enter the code once within ten minutes.\n\n'
      cat "$runtime/authorize"
      printf '\n\nKeep this code out of chat. This replaces any previous device authorization.\n'
    )
    ;;
  status)
    owned "$unit"
    systemctl --user is-enabled "$unit"
    systemctl --user is-active "$unit"
    ready
    ensure_build
    printf '%s\n' "$managed" ;;
  stop|restart) owned "$unit"; systemctl --user "$1" "$unit" ;;
  disable)
    owned "$unit"
    systemctl --user disable --now "$unit"
    rm -f "$dir/$unit" "$state/profile.json"
    systemctl --user daemon-reload
    ;;
  *) fail 'Usage: ./roam.sh install|connect|status|restart|stop|disable' ;;
esac
