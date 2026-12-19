#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$(realpath "$0")")"
if [[ $OSTYPE == darwin* ]]; then source updates/mac.sh nightly "$@"; fi
case "${1:-status}" in
  install|pause|resume|disable) exec ./updates/service.sh "$@" ;;
  status)
    systemctl --user show roam-chat-context-update.timer -p UnitFileState -p ActiveState -p NextElapseUSecRealtime 2>/dev/null || :
    exec /usr/bin/python3 -EsB updates/nightly.py status ;;
  *) exec /usr/bin/python3 -EsB updates/nightly.py "$@" ;;
esac
