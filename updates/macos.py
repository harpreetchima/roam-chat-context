"""Identity checks for reviewed stable macOS releases."""

import platform
import plistlib
import subprocess
import tempfile
from pathlib import Path

from source import COMMITS, STABLES, Quarantine, Review, digest

APP = Path("/Applications/T3 Code (Beta).app")
REQUIREMENT = (
    'anchor apple generic and identifier "com.t3tools.t3code" '
    'and certificate leaf[subject.OU] = "ARK85ZXQ4Z"'
)
# Signed arm64 distributions, embedded t3codeCommitHash 64fe9a63cd58 and
# 7d83e0cad934 respectively.
ASARS = {
    "v0.1.16": "b3633a09e93a6f227742043f82c797e49b1db2da704ef13492426ecf41ec80b2",
    "v0.1.17": "280cb2c7a63eebd83b0441c6270e982696ed578c82851b4ad4588f647a968dec",
}


def _bundle():
    if platform.machine() != "arm64":
        raise Review("macOS requires Apple silicon and a reviewed T3 desktop")
    if APP.resolve() != APP or not APP.is_dir():
        raise Review(f"Expected the official desktop at {APP}")
    bundle = APP / "Contents"
    info = plistlib.loads((bundle / "Info.plist").read_bytes())
    tag = "v" + info["CFBundleShortVersionString"]
    if tag not in STABLES:
        raise Review(
            "Unsupported T3 desktop. This macOS port supports "
            + ", ".join(STABLES)
            + "."
        )
    return bundle, info, tag


def desktop_tag():
    return _bundle()[2]


def desktop(tag=None, sha=None):
    bundle, info, installed = _bundle()
    tag = installed if tag is None else tag
    if (
        tag != installed
        or tag not in COMMITS
        or (sha is not None and sha != COMMITS[tag])
    ):
        raise Review("Requested T3 desktop does not match the installed reviewed build")
    for args in (
        ["/usr/bin/codesign", "--verify", "--deep", "--strict", "-R=" + REQUIREMENT],
        ["/usr/sbin/spctl", "--assess", "--type", "execute"],
    ):
        if subprocess.run(
            [*args, APP], timeout=90, capture_output=True, check=False
        ).returncode:
            raise Quarantine("Desktop signature or Gatekeeper assessment failed")
    archive = bundle / "Resources/app.asar"
    if digest(archive) != ASARS[tag]:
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
