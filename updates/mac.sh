# Sourced only on Darwin. Use a prepared venv or Python with PyYAML installed.
python="$PWD/.venv/bin/python3"
[[ -x "$python" ]] || python=python3
"$python" -IB -c 'import sys,yaml; sys.exit(sys.version_info < (3,11))' 2>/dev/null ||
  { echo 'Install Python 3.11+ and PyYAML. See SETUP.md.' >&2; exit 1; }
case "$1" in
  nightly)
    shift
    case "${1:-status}" in
      install|pause|resume|disable) echo "macOS update checks are manual." >&2; exit 1 ;;
    esac
    if (( $# == 0 )); then set -- status; fi
    exec "$python" -EsB updates/nightly.py "$@" ;;
  *) exec "$python" -EsB updates/mac_cli.py "$@" ;;
esac
