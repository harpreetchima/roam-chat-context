"""Identity checks for reviewed stable macOS releases."""

import platform
import plistlib
import subprocess
import tempfile
from pathlib import Path

from source import COMMITS, STABLE, STABLE_17, Quarantine, Review, digest

APP = Path("/Applications/T3 Code (Beta).app")
REQUIREMENT = (
    'anchor apple generic and identifier "com.t3tools.t3code" '
    'and certificate leaf[subject.OU] = "ARK85ZXQ4Z"'
)
# Signed arm64 distribution, embedded t3codeCommitHash 64fe9a63cd58.
ASAR = "b3633a09e93a6f227742043f82c797e49b1db2da704ef13492426ecf41ec80b2"


ARCHIVES = {
    STABLE: ASAR,
    STABLE_17: "280cb2c7a63eebd83b0441c6270e982696ed578c82851b4ad4588f647a968dec",
}


def bundle_info():
    if platform.machine() != "arm64" or APP.resolve() != APP or not APP.is_dir():
        raise Review(f"Expected the official Apple silicon desktop at {APP}")
    return plistlib.loads((APP / "Contents/Info.plist").read_bytes())


def installed_tag():
    tag = "v" + bundle_info()["CFBundleShortVersionString"]
    desktop(tag)
    return tag


def desktop(tag, sha=None):
    if tag not in ARCHIVES or (sha is not None and sha != COMMITS[tag]):
        raise Review("Unsupported T3 desktop. Expected " + " or ".join(ARCHIVES))
    bundle = APP / "Contents"
    info = bundle_info()
    if "v" + info["CFBundleShortVersionString"] != tag:
        raise Review("Installed T3 version differs from requested version")
    for args in (
        ["/usr/bin/codesign", "--verify", "--deep", "--strict", "-R=" + REQUIREMENT],
        ["/usr/sbin/spctl", "--assess", "--type", "execute"],
    ):
        if subprocess.run(
            [*args, APP], timeout=90, capture_output=True, check=False
        ).returncode:
            raise Quarantine("Desktop signature or Gatekeeper assessment failed")
    archive = bundle / "Resources/app.asar"
    if digest(archive) != ARCHIVES[tag]:
        raise Quarantine("Desktop archive differs from the reviewed release")
    exe = bundle / "MacOS" / info["CFBundleExecutable"]
    # Finder installations need not have ~/.t3/bin on PATH. Invoke exactly the CLI
    # used by that shim from the validated app, with no access to inherited tokens.
    with tempfile.TemporaryDirectory() as home:
        result = subprocess.run(
            [exe, archive / "apps/server/dist/bin.mjs", "--version"],
            env={
                "PATH": "/usr/bin:/bin",
                "HOME": home,
                "T3CODE_HOME": home,
                "ELECTRON_RUN_AS_NODE": "1",
            },
            cwd=home,
            check=False,
            capture_output=True,
            text=True,
            timeout=35,
        )
    if result.returncode or result.stdout.strip() != "t3 " + tag:
        raise Quarantine("Bundled T3 CLI does not match the desktop")
    return APP
