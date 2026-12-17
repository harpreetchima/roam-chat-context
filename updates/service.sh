#!/usr/bin/env bash
# User-level scheduling is independent of helper credentials.
set -euo pipefail
umask 077
cd "$(dirname "$(realpath "$0")")/.."
source updates/units.sh
name=$updater
case "${1:-}" in
  install)
    (( $# <= 2 )) || fail 'Usage: ./nightly.sh install [HH:MM]'
    available "$name.timer" "$name.service"
    at=${2-03:00}
    if (( $# == 1 )) && [[ -f "$dir/$name.timer" ]]; then
      at=$(sed -n 's/^OnCalendar=\*-\*-\* \([0-9][0-9]:[0-9][0-9]\):00$/\1/p' "$dir/$name.timer")
    fi
    valid_time "$at"
    unit_paths
    mkdir -p "$dir"
    tmp=$(mktemp -d "$dir/.roam-update-XXXXXX")
    trap 'rm -f "$tmp/$name.service" "$tmp/$name.timer"; rmdir "$tmp"' EXIT
    cat > "$tmp/$name.service" <<UNIT
$mark
[Unit]
Description=Verify Roam Chat Context frontend updates
[Service]
Type=oneshot
WorkingDirectory=$PWD
Environment=PATH=$service_path
ExecStart=$PWD/nightly.sh check
TimeoutStartSec=3h
UMask=0077
LimitCORE=0
Nice=10
SuccessExitStatus=75
UNIT
    cat > "$tmp/$name.timer" <<UNIT
$mark
[Unit]
Description=Check Roam Chat Context daily at $at local time
[Timer]
OnCalendar=*-*-* $at:00
Persistent=yes
AccuracySec=1s
[Install]
WantedBy=timers.target
UNIT
    systemd-analyze --user verify "$tmp/$name.service" "$tmp/$name.timer"
    mv -T "$tmp/$name.service" "$dir/$name.service"
    mv -T "$tmp/$name.timer" "$dir/$name.timer"
    systemctl --user daemon-reload
    systemctl --user enable "$name.timer"
    systemctl --user restart "$name.timer"
    ;;
  pause|resume|disable)
    owned "$name.timer"
    owned "$name.service"
    if [[ $1 == resume ]]; then
      systemctl --user enable --now "$name.timer"
    else
      systemctl --user disable --now "$name.timer"
      if [[ $1 == disable ]]; then
        ./nightly.sh manual
        rm -f "$dir/$name.timer" "$dir/$name.service"
        systemctl --user daemon-reload
      fi
    fi ;;
  *) exit 2 ;;
esac
