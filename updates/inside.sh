#!/usr/bin/env bash
# Both platforms run this phase inside their offline sandbox.
set -euo pipefail
if [[ $OSTYPE == darwin* ]]; then
  connector=$(cd "$(dirname "$0")/.." && pwd)
  node "$connector/checks/isolation.cjs"
else
  connector=/connector
  mkdir -p /tmp/.X11-unix
  chmod 1777 /tmp/.X11-unix
  chmod 700 /run/build
  /Xvfb :97 -screen 0 1440x980x24 -nolisten tcp -ac -extension GLX -displayfd 3 3>/tmp/display-ready &
  xpid=$!
  trap 'kill "$xpid" 2>/dev/null || true' EXIT
  for i in {1..100};do test -s /tmp/display-ready && break; sleep .05;done
  test -s /tmp/display-ready || { echo 'No isolated X display'; exit 1; }
  test -z "${SSH_AUTH_SOCK-}${DBUS_SESSION_BUS_ADDRESS-}${WAYLAND_DISPLAY-}"
  [[ $(ls -A /home) == build ]]
  test "$(ls /sys/class/net 2>/dev/null || true)" = ""
  node --input-type=module - <<'JS'
import { networkInterfaces } from "node:os";
import assert from "node:assert/strict";
assert(Object.values(networkInterfaces()).flat().every(i=>i.internal));
assert.equal(await fetch("http://127.0.0.1:39548/v2/hello").then(()=>true,()=>false),false);
console.log("PASS isolated network and display");
JS
fi
if [[ "$1" = probe ]];then exit 0;fi
runtime=apps/desktop/node_modules/electron
if [[ -f .git/fixture-electron.zip ]];then
  mkdir -p "$runtime/dist"
  bsdtar -xf .git/fixture-electron.zip -C "$runtime/dist"
  if [[ $OSTYPE == darwin* ]]; then
    printf Electron.app/Contents/MacOS/Electron >"$runtime/path.txt"
  else
    printf electron >"$runtime/path.txt"
  fi
fi
if [[ "$1" = desktop ]];then
  node "$connector/checks/profile.ts"
  exit
fi
vp --version
# The router generator must run before the type check on a new base.
build_id=$(cat .git/roam-build-id)
[[ $build_id =~ ^[0-9a-f]{64}$ ]]
(cd apps/web && vp build --base "/builds/$build_id/")
python3 -IB "$connector/updates/assets.py"
export ROAM_ISOLATED_TESTS=1
bash "$connector/checks/verify.sh"
git diff --check HEAD -- apps/web pnpm-lock.yaml
git diff --no-color --diff-algorithm=histogram --src-prefix=c/ --dst-prefix=w/ --binary --full-index HEAD -- apps/web pnpm-lock.yaml >.git/frontend.patch
git apply --reverse --check .git/frontend.patch
git diff --name-only HEAD >.git/changed
git ls-files --others --exclude-standard apps/web >.git/untracked
echo "PASS complete verification"
