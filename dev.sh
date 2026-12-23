#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
python=python3
if [[ -x .venv/bin/python3 ]]; then python=.venv/bin/python3; fi
"$python" -IB -c 'import sys, yaml; sys.exit(sys.version_info < (3,11))' ||
  { echo "Install Python 3.11+ and PyYAML. See SETUP.md." >&2; exit 1; }
exec "$python" -EsB updates/dev.py "$@"
