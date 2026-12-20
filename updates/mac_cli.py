"""Manual installation and the per-user macOS helper LaunchAgent."""

import fcntl
import http.client
import os
import plistlib
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from build import CACHE, LIVE, STATE
from macos import installed_tag
from source import ROOT, Review

LABEL = "com.roam-chat-context.helper"
DOMAIN = f"gui/{os.getuid()}"
SERVICE = DOMAIN + "/" + LABEL
PLIST = Path.home() / "Library/LaunchAgents" / (LABEL + ".plist")
DATA = STATE.parent / "roam-chat-context"
RUNTIME = DATA / "runtime"
READY = RUNTIME / "roam-chat-context/ready"
CODE = READY.with_name("authorize")
VAULT = ROOT / ".tools/keychain"


def launch(*args, check=True):
    return subprocess.run(
        ["/bin/launchctl", *args],
        capture_output=True,
        check=check,
        text=True,
        timeout=20,
    )


def owned(config):
    return (
        config.get("Label") == LABEL
        and config.get("WorkingDirectory") == str(ROOT)
        and config.get("ProgramArguments", [])[1:] == [str(ROOT / "helper/service.ts")]
        and config.get("EnvironmentVariables", {}).get("XDG_STATE_HOME")
        == str(DATA.parent)
    )


def job(required=True):
    # A loaded label can outlive a deleted/replaced plist. Check both.
    exists = PLIST.exists()
    if any(p.resolve() != p for p in (DATA, RUNTIME, READY.parent)):
        raise Review("Redirected helper state directory")
    if PLIST.parent.resolve() != PLIST.parent:
        raise Review("Redirected LaunchAgents directory")
    if PLIST.is_symlink() or (
        exists
        and (
            PLIST.stat().st_uid != os.getuid()
            or PLIST.stat().st_mode & 0o022
            or not owned(plistlib.loads(PLIST.read_bytes()))
        )
    ):
        raise Review("LaunchAgent belongs to a different installation")
    result = launch("print", SERVICE, check=False)
    loaded = not result.returncode
    if loaded and (
        not exists
        or f"path = {PLIST}\n" not in result.stdout
        or f"working directory = {ROOT}\n" not in result.stdout
    ):
        raise Review("LaunchAgent label is already in use")
    if required and not exists:
        raise Review("Install the helper first")
    return loaded


def private(path):
    path.mkdir(mode=0o700, parents=True, exist_ok=True)
    if (
        path.resolve() != path
        or path.stat().st_uid != os.getuid()
        or path.stat().st_mode & 0o077
    ):
        raise Review(f"Expected a private directory at {path}")


def verified():
    tag = installed_tag()
    subprocess.run(
        [ROOT / "nightly.sh", "verify-live", tag],
        check=True,
        stdout=subprocess.DEVNULL,
    )
    return tag


def ready():
    for _ in range(90):
        result = launch("print", SERVICE, check=False)
        pid = re.search(r"^\s*pid = (\d+)$", result.stdout, re.MULTILINE)
        if pid and READY.is_file() and READY.read_text() == pid[1]:
            conn = http.client.HTTPConnection("127.0.0.1", 39548, timeout=2)
            try:
                conn.request(
                    "POST",
                    "/v2/hello",
                    body=b"",
                    headers={
                        "Origin": "t3code://app",
                        "Content-Type": "application/jose",
                    },
                )
                response = conn.getresponse()
                if response.status == 200 and re.fullmatch(
                    rb"[0-9a-f-]{36}", response.read()
                ):
                    return
            finally:
                conn.close()
        time.sleep(0.1)
    raise Review("Helper unavailable. Check the user LaunchAgent and port 39548.")


def port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 39548))


def service(action):
    loaded = job(action != "install")
    if action in ("stop", "disable"):
        if loaded:
            launch("bootout", SERVICE)
        if action == "disable":
            PLIST.unlink()
            (DATA / "profile.json").unlink(missing_ok=True)
        CODE.unlink(missing_ok=True)
        READY.unlink(missing_ok=True)
        return
    if action not in ("install", "status", "restart", "connect"):
        raise Review("Use ./roam.sh install|status|restart|connect|stop|disable")

    tag = verified()
    if action == "install":
        if not loaded:
            port()
        for folder in (DATA, RUNTIME, READY.parent):
            private(folder)
        node = shutil.which("node")
        subprocess.run(
            [node, "--input-type=module", "-e", 'await import("jose")'], check=True
        )
        subprocess.run(["/usr/bin/codesign", "--verify", "--strict", VAULT], check=True)
        config = {
            "Label": LABEL,
            "WorkingDirectory": str(ROOT),
            "ProgramArguments": [node, str(ROOT / "helper/service.ts")],
            "EnvironmentVariables": {
                "XDG_STATE_HOME": str(DATA.parent),
                "XDG_RUNTIME_DIR": str(RUNTIME),
            },
            "RunAtLoad": True,
            "KeepAlive": {"SuccessfulExit": False},
            "Umask": 0o077,
            "SoftResourceLimits": {"Core": 0},
        }
        PLIST.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=PLIST.parent) as tmp:
            candidate = Path(tmp) / PLIST.name
            candidate.write_bytes(plistlib.dumps(config))
            if loaded:
                launch("bootout", SERVICE)
            candidate.replace(PLIST)
        launch("bootstrap", DOMAIN, str(PLIST))
    elif action == "status" and not loaded:
        raise Review("Helper stopped")
    elif not loaded:
        port()
        launch("bootstrap", DOMAIN, str(PLIST))
    elif action == "restart":
        launch("kickstart", "-k", SERVICE)
    ready()
    if action == "connect":
        CODE.unlink(missing_ok=True)
        launch("kill", "SIGUSR1", SERVICE)
        for _ in range(50):
            if CODE.is_file() and CODE.stat().st_size:
                break
            time.sleep(0.1)
        else:
            raise Review("No pairing code available")
        # AppleScript reads the private file. The code never goes through argv.
        subprocess.run(
            ["/usr/bin/osascript", "-", str(CODE)],
            input="""
on run argv
  set pairing to read (POSIX file (item 1 of argv)) as «class utf8»
  display dialog "Enter this code in Settings → Roam Research within ten minutes. Pairing replaces any previous profile." & return & return & pairing with title "Roam Chat Context" buttons {"Done"} default button "Done" giving up after 600
end run
""",
            text=True,
            capture_output=True,
            check=True,
        )
    else:
        print(f"Helper active · {tag}\nView → Use Custom Frontend…\n{LIVE}")
        if action == "install":
            print(
                "Open Settings → Roam Research → Connect this device. For manual pairing, use ./roam.sh connect."
            )


def install(mode):
    if mode in ("--help", "-h"):
        print("./install.sh [--check|--prepare-only]  (manual updates on macOS)")
        return
    if mode not in ("", "--check", "--prepare-only"):
        raise Review(
            "Use ./install.sh [--check|--prepare-only]. macOS checks are manual."
        )
    for tool in ("node", "npm", "git", "swiftc", "sandbox-exec", "bsdtar", "xcrun"):
        if not shutil.which(tool):
            raise Review(f"Missing prerequisite: {tool}")
    subprocess.run(
        [
            "node",
            "-e",
            (
                'process.exit(process.arch !== "arm64" || '
                "parseInt(process.versions.node) < 24 ? 1 : 0)"
            ),
        ],
        check=True,
    )
    tag = installed_tag()
    if not job(False):
        port()
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(
            [sys.executable, "-EsB", ROOT / "updates/macos_sandbox.py", "probe", tmp],
            check=True,
        )
    if shutil.disk_usage(ROOT).free < 10 * (1 << 30):
        raise Review("At least 10 GiB free space required")
    print(f"Prerequisites verified for {tag}", flush=True)
    if mode == "--check":
        return
    if mode and (STATE / "automatic").exists():
        raise Review("Use ./nightly.sh manual before staging")
    for folder in (CACHE, STATE):
        private(folder)
    with (STATE / "install.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_NB | fcntl.LOCK_EX)
        subprocess.run(
            [
                "npm",
                "ci",
                "--include=dev",
                "--include=optional",
                "--ignore-scripts",
                "--no-audit",
                "--no-fund",
            ],
            check=True,
        )
        if not os.access(ROOT / "node_modules/@pnpm/exe.darwin-arm64/pnpm", os.X_OK):
            raise Review("Missing locked Apple silicon pnpm binary")
        subprocess.run(
            [
                "node",
                "node_modules/playwright-core/cli.js",
                "install",
                "--only-shell",
                "chromium",
            ],
            check=True,
            env={**os.environ, "PLAYWRIGHT_BROWSERS_PATH": str(CACHE / "browsers")},
        )
        subprocess.run(
            [ROOT / "nightly.sh", "stage" if mode else "prepare", tag], check=True
        )
        if mode:
            subprocess.run([ROOT / "nightly.sh", "verify", tag], check=True)
            print("Prepared only. No services or scheduling changed.")
            return
        if VAULT.parent.resolve() != VAULT.parent:
            raise Review("Redirected Keychain bridge directory")
        VAULT.parent.mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir=VAULT.parent) as tmp:
            binary = Path(tmp) / "keychain"
            subprocess.run(
                ["/usr/bin/swiftc", "-O", ROOT / "helper/keychain.swift", "-o", binary],
                check=True,
            )
            binary.replace(VAULT)
        subprocess.run([ROOT / "nightly.sh", "auto"], check=True)
        service("install")


if __name__ == "__main__":
    try:
        if os.getuid() == 0 or len(sys.argv) > 3:
            raise Review("Use one action as your desktop user")
        if sys.argv[1] == "install":
            install(sys.argv[2] if len(sys.argv) == 3 else "")
        else:
            service(sys.argv[2] if len(sys.argv) == 3 else "status")
    except (OSError, Review, ValueError, subprocess.SubprocessError) as error:
        sys.exit(str(error))
