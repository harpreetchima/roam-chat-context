# Sourced from the checkout root. A unit from a different checkout belongs to its owner.
dir="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
mark="# Managed by roam-chat-context in $PWD"
helper=roam-chat-context.service
updater=roam-chat-context-update
fail() { printf '%s\n' "$*" >&2; exit 1; }
valid_time() {
  [[ $1 =~ ^([01][0-9]|2[0-3]):[0-5][0-9]$ ]] || fail 'Use 24-hour HH:MM local time, e.g. 03:00.'
}
owned() {
  local file="$dir/$1"
  [[ ! -L "$file" && -f "$file" && "$(head -n 1 "$file")" == "$mark" ]] ||
    fail "No unit owned by this checkout at $file"
}
available() {
  local unit file
  for unit in "$@"; do
    file="$dir/$unit"
    if [[ -e "$file" || -L "$file" ]]; then owned "$unit"; fi
  done
}
unit_paths() {
  node_bin=$(node -p process.execPath)
  cli_dir=$(dirname "$(command -v t3)")
  for path in "$PWD" "$node_bin" "$cli_dir" "$(command -v Xvfb)"; do
    [[ $path =~ ^/[a-zA-Z0-9_/.-]+$ ]] || fail 'Use absolute paths without whitespace or special characters for the checkout, Node, Xvfb and t3.'
  done
  service_path="$(dirname "$node_bin"):$cli_dir:$(dirname "$(command -v Xvfb)"):/usr/local/bin:/usr/bin"
}
