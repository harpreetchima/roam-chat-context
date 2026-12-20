#!/usr/bin/env bash
# Use an extracted and digest-checked T3 AppImage, never a running profile.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
xvfb=$(command -v Xvfb)
pw=$(realpath "$1"/node_modules/.pnpm/playwright@*/node_modules/playwright)
core=$(realpath "$(dirname "$pw")/playwright-core")
[[ "$pw" == "$1"/node_modules/.pnpm/*/node_modules/playwright &&
   "$core" == "$1"/node_modules/.pnpm/*/node_modules/playwright-core ]] || exit 1
node_bin=$(node -p process.execPath)
ulimit -c 0
exec bwrap --unshare-all --die-with-parent --new-session --clearenv --cap-drop ALL \
 --ro-bind /usr /usr --symlink usr/lib /lib64 --symlink usr/lib /lib --symlink usr/bin /bin \
 --ro-bind /etc/fonts /etc/fonts --ro-bind /etc/hosts /etc/hosts --ro-bind /etc/ld.so.cache /etc/ld.so.cache \
 --dev /dev --proc /proc --tmpfs /tmp --dir /tmp/.X11-unix --dir /home/build --dir /run/build \
 --ro-bind "$node_bin" /node/bin/node --ro-bind "$xvfb" /Xvfb --ro-bind "$2" /desktop --ro-bind "$3" /managed \
 --ro-bind "$root/helper" /helper --ro-bind "$root/checks" /checks \
 --ro-bind "$root/node_modules/jose" /node_modules/jose \
 --ro-bind "$root/node_modules/ignore" /node_modules/ignore \
 --ro-bind "$root/node_modules/yaml" /node_modules/yaml \
 --ro-bind "$root/updates/loader-test.cjs" /test.cjs --ro-bind "$pw" /pw \
 --ro-bind "$core" /playwright-core \
 --symlink /playwright-core /node_modules/playwright-core --setenv HOME /home/build --setenv USER build \
 --setenv PATH /node/bin:/usr/bin --setenv DISPLAY :97 --setenv XDG_RUNTIME_DIR /run/build \
 --setenv LANG C.UTF-8 --setenv ELECTRON_DISABLE_SANDBOX 1 --setenv __EGL_VENDOR_LIBRARY_FILENAMES /usr/share/glvnd/egl_vendor.d/50_mesa.json \
 --chdir /home/build /bin/bash -euc '
  chmod 700 /run/build
  echo "build:x:$(id -u):$(id -g):Builder:/home/build:/bin/bash" > /etc/passwd
  echo "build:x:$(id -g):" >/etc/group
  /Xvfb :97 -screen 0 1440x980x24 -nolisten tcp -ac -extension GLX -displayfd 3 3>/tmp/ready &
  for i in {1..100};do test -s /tmp/ready && break; sleep .05;done
  test -s /tmp/ready
  exec node /test.cjs "$@"
 ' -- "$4" "${5:-normal}"
