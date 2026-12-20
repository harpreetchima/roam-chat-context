#!/usr/bin/env bash
# Called only by the local builder with owned disposable directories.
set -euo pipefail
ulimit -c 0
phase=$1
work=$(realpath "$2")
root=$(cd "$(dirname "$0")/.." && pwd)
cache=${XDG_CACHE_HOME:-$HOME/.cache}/roam-chat-context-updater
pnpm="$root/node_modules/@pnpm/exe.linux-x64/pnpm"
node_bin=$(node -p process.execPath)
xvfb=$(command -v Xvfb)
common=(--unshare-all --new-session --die-with-parent --clearenv --cap-drop ALL
  --ro-bind /usr /usr --symlink usr/lib /lib --symlink usr/lib /lib64 --symlink usr/bin /bin
  --ro-bind /etc/ld.so.cache /etc/ld.so.cache --ro-bind /etc/fonts /etc/fonts
  --ro-bind /etc/hosts /etc/hosts --dev /dev --proc /proc --tmpfs /tmp
  --dir /tmp/.X11-unix --dir /run --dir /home/build --dir /run/build
  --ro-bind "$node_bin" /node/bin/node
  --setenv PATH /node/bin:/usr/bin --setenv VP_NO_UPDATE_CHECK 1
  --setenv HOME /home/build --setenv USER build --setenv LANG C.UTF-8
  --setenv XDG_RUNTIME_DIR /run/build --setenv T3CODE_DEV_SEED 0
  --setenv GOMAXPROCS 6 --setenv RAYON_NUM_THREADS 6 --setenv CI 1
  --setenv GIT_CONFIG_NOSYSTEM 1 --setenv GIT_CONFIG_GLOBAL /dev/null
  --setenv __EGL_VENDOR_LIBRARY_FILENAMES /usr/share/glvnd/egl_vendor.d/50_mesa.json
  --bind "$work" /work --chdir /work)
case "$phase" in
  deps)
    # Only the pinned package manager and reviewed pnpm hook have network access.
    mkdir -p "$cache/npm"
    certs=$(realpath /etc/ssl/certs/ca-certificates.crt)
    exec bwrap "${common[@]}" --share-net --ro-bind "$pnpm" /node/bin/pnpm --ro-bind /etc/resolv.conf /etc/resolv.conf \
      --ro-bind "$certs" /etc/ssl/certs/ca-certificates.crt \
      --bind "$cache/npm" /npm --setenv SSL_CERT_FILE /etc/ssl/certs/ca-certificates.crt \
      /node/bin/pnpm install --frozen-lockfile \
        --ignore-scripts --store-dir=/npm/store --package-import-method=copy --reporter=append-only
    ;;
  probe)
    exec bwrap "${common[@]}" --ro-bind "$xvfb" /Xvfb --setenv DISPLAY :97 \
      --ro-bind "$root/updates/inside.sh" /inside.sh /bin/bash /inside.sh probe
    ;;
  verify|desktop)
    exec bwrap "${common[@]}" --ro-bind "$xvfb" /Xvfb --ro-bind "$cache/browsers" /browsers \
      --setenv PATH /node/bin:/work/node_modules/.bin:/usr/bin --setenv PLAYWRIGHT_BROWSERS_PATH /browsers --setenv DISPLAY :97 \
      --ro-bind "$root/checks" /connector/checks --ro-bind "$root/helper" /connector/helper \
      --ro-bind "$root/node_modules/jose" /connector/node_modules/jose \
      --ro-bind "$root/node_modules/ignore" /connector/node_modules/ignore \
      --ro-bind "$root/node_modules/yaml" /connector/node_modules/yaml \
      --ro-bind "$root/updates" /connector/updates --setenv T3_CHECKOUT /work \
      --setenv ELECTRON_DISABLE_SANDBOX 1 --setenv ELECTRON_OZONE_PLATFORM_HINT x11 \
      /bin/bash /connector/updates/inside.sh "$phase"
    ;;
  *) exit 2;;
esac
