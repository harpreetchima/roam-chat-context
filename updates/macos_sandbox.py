"""Run build tools and disposable desktop checks under a deny-by-default macOS profile."""

import re
import shutil
import socket
import subprocess
import sys
import tempfile
from pathlib import Path

from build import CACHE
from source import ROOT

PROFILE = """
(version 1)
(deny default)
(import "system.sb")
(allow process-fork process-exec)
(deny process-exec (literal "/usr/bin/security") (literal "/bin/launchctl"))
(allow signal (target same-sandbox))
(allow file-read-metadata file-test-existence)
(allow file-read* file-map-executable
  (subpath "/bin") (subpath "/usr/bin") (subpath "/usr/libexec")
  (subpath "/Applications/Xcode.app") (subpath "/Library/Developer")
  (subpath "/opt/homebrew/Cellar") (subpath "/opt/homebrew/opt")
  (literal "/opt/homebrew/etc/openssl@3/openssl.cnf") (subpath "/private/etc/ssl") (literal "/private/etc/hosts")
  (subpath (param "NODE")) (subpath (param "WORK"))
  (subpath (param "SCRATCH")))
(allow file-write* (subpath (param "SCRATCH")))
(allow file-read* file-write* (literal "/dev/null") (literal "/dev/zero"))
(deny mach-lookup (global-name-prefix "com.apple.securityd")
                  (global-name-prefix "com.apple.SecurityServer"))
"""

DEPS = """
(system-network)
(allow network-outbound (remote tcp "*:443") (literal "/private/var/run/mDNSResponder"))
(allow file-read* file-map-executable (literal (param "PNPM")))
(allow file-read* file-write* (subpath (param "STORE")))
"""

OFFLINE = """
(system-graphics)
(allow mach-register mach-lookup
  (global-name-prefix "com.github.Electron.MachPortRendezvousServer.")
  (global-name-prefix "ARK85ZXQ4Z.com.t3tools.t3code.MachPortRendezvousServer.")
  (global-name-prefix "org.chromium.Chromium.MachPortRendezvousServer."))
(allow file-read* file-map-executable
  (literal (param "ROOT")) (literal (param "PACKAGE")) (subpath (param "CHECKS")) (subpath (param "HELPER")) (subpath (param "JOSE")) (subpath (param "IGNORE")) (subpath (param "YAML"))
  (subpath (param "BROWSERS")) (subpath (param "UPDATES"))
  (subpath "/Library/Fonts"))
(allow mach-lookup
  (global-name "com.apple.coreservices.launchservicesd")
  (global-name "com.apple.CoreServices.coreservicesd")
  (global-name "com.apple.windowserver.active")
  (global-name "com.apple.windowserver")
  (global-name "com.apple.FontObjectsServer")
  (global-name "com.apple.fonts")
  (global-name "com.apple.lsd.mapdb"))
(allow network-bind network-inbound (local ip "localhost:*"))
(allow network-outbound (remote ip "localhost:*"))
(deny network-outbound (remote ip "localhost:39548"))
(allow network* (subpath (param "SCRATCH")))
"""


def run(phase, path, *args):
    work = Path(path).resolve(strict=True)
    node = Path(shutil.which("node")).resolve(strict=True)
    pnpm = ROOT / "node_modules/@pnpm/exe.darwin-arm64/pnpm"
    store = CACHE / "npm"
    browsers = CACHE / "browsers"
    profile = PROFILE
    with tempfile.TemporaryDirectory(prefix="rcc-", dir="/private/tmp") as folder:
        scratch = Path(folder)
        home = scratch / "home"
        home.mkdir()
        (scratch / "node").symlink_to(node)
        for tool in ("git", "python3"):
            binary = subprocess.check_output(
                ["/usr/bin/xcrun", "--find", tool], text=True
            ).strip()
            (scratch / tool).symlink_to(binary)
        env = {
            "HOME": str(home),
            "CFFIXED_USER_HOME": str(home),
            "USER": "build",
            "LANG": "en_US.UTF-8",
            "TMPDIR": folder + "/",
            "XDG_RUNTIME_DIR": folder,
            "T3CODE_HOME": str(home / ".t3"),
            "T3CODE_DISABLE_AUTO_UPDATE": "1",
            "T3CODE_DEV_SEED": "0",
            "CI": "1",
            "GIT_CONFIG_NOSYSTEM": "1",
            "GIT_CONFIG_GLOBAL": "/dev/null",
            "VP_NO_UPDATE_CHECK": "1",
            "PATH": f"{scratch}:/usr/bin:/bin",
            "GOMAXPROCS": "3",
            "GOMEMLIMIT": "3300MiB",
            "RAYON_NUM_THREADS": "4",
        }
        params = {
            "ROOT": ROOT,
            "PACKAGE": ROOT / "package.json",
            "NODE": node,
            "WORK": work,
            "SCRATCH": scratch,
            "PNPM": pnpm,
            "STORE": store,
            "BROWSERS": browsers,
            "CHECKS": ROOT / "checks",
            "HELPER": ROOT / "helper",
            "IGNORE": ROOT / "node_modules/ignore",
            "YAML": ROOT / "node_modules/yaml",
            "JOSE": ROOT / "node_modules/jose",
            "UPDATES": ROOT / "updates",
        }
        if phase in ("deps", "verify", "probe"):
            profile += '(allow file-write* (subpath (param "WORK")))\n'
        if phase == "deps":
            store.mkdir(parents=True, exist_ok=True)
            profile += DEPS
            cmd = [
                pnpm,
                "install",
                "--frozen-lockfile",
                "--ignore-scripts",
                f"--store-dir={store}/store",
                "--package-import-method=copy",
                "--reporter=append-only",
            ]
        else:
            profile += OFFLINE
            # Exclude listeners already in use, including local T3 servers.
            listeners = subprocess.run(
                ["/usr/sbin/lsof", "-nP", "-iTCP", "-sTCP:LISTEN", "-Fn"],
                capture_output=True,
                check=False,
                text=True,
                timeout=15,
            )
            if listeners.returncode not in (0, 1):
                raise RuntimeError("Cannot inventory local listeners")
            for port in sorted(
                set(re.findall(r"^n.*:(\d+)$", listeners.stdout, re.MULTILINE))
            ):
                profile += f'(deny network-outbound (remote tcp "localhost:{port}"))\n'
            env.update(T3_CHECKOUT=str(work), PLAYWRIGHT_BROWSERS_PATH=str(browsers))
            if phase in ("verify", "probe"):
                env["PATH"] += f":{work}/node_modules/.bin"
                cmd = ["/bin/bash", ROOT / "updates/inside.sh", phase]
            elif phase == "packaged":
                app, managed, tag, scenario = args
                # A preceding desktop may still own its server port while
                # launchd reaps it. A new profile must not reuse that listener.
                with socket.socket() as sock:
                    sock.bind(("127.0.0.1", 0))
                    env["T3CODE_PORT"] = str(sock.getsockname()[1])
                # Chromium uses confstr(_CS_DARWIN_USER_TEMP_DIR), ignoring
                # TMPDIR, for its singleton socket. No host socket connections.
                temp = Path(
                    subprocess.check_output(
                        ["/usr/bin/getconf", "DARWIN_USER_TEMP_DIR"], text=True
                    ).strip()
                ).resolve()
                if not re.fullmatch(r"/private/var/folders/[\w-]+/[\w-]+/T", str(temp)):
                    raise ValueError("Unexpected Darwin socket directory")
                profile += f"""
(allow file-write-create (require-all (vnode-type DIRECTORY)
  (regex #"^{temp}/scoped_dir[a-zA-Z0-9]+$")))
(allow file-write-create network-bind network-inbound
  (regex #"^{temp}/scoped_dir[a-zA-Z0-9]+/Singleton(Socket|Cookie)$"))
"""
                params.update(
                    APP=app,
                    MANAGED=managed,
                    PLAYWRIGHT=ROOT / "node_modules/playwright-core",
                )
                profile += """
(allow file-read* file-map-executable
  (subpath (param "APP")) (subpath (param "MANAGED")) (subpath (param "PLAYWRIGHT")))
"""
                cmd = [
                    node,
                    ROOT / "updates/loader-test.cjs",
                    tag,
                    scenario,
                    app,
                    managed,
                ]
            else:
                raise ValueError("Unknown phase")
        sandbox = [
            "/usr/bin/sandbox-exec",
            *[f"-D{k}={v}" for k, v in params.items()],
            "-p",
            profile,
        ]
        if phase == "packaged":
            subprocess.run(
                [*sandbox, node, ROOT / "checks/isolation.cjs"],
                cwd=home,
                env=env,
                check=True,
            )
        return subprocess.run(
            [*sandbox, *cmd], cwd=work, env=env, check=False
        ).returncode


if __name__ == "__main__":
    sys.exit(run(*sys.argv[1:]))
